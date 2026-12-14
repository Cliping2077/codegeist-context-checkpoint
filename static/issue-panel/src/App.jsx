import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';

const STATUS_META = {
  NO_CHECKPOINT: {
    label: 'No checkpoint',
    bannerClass: 'cp-banner cp-banner-none',
    lozengeClass: 'cp-lozenge cp-lozenge-none',
  },
  UNCHANGED: {
    label: 'Unchanged',
    bannerClass: 'cp-banner cp-banner-same',
    lozengeClass: 'cp-lozenge cp-lozenge-same',
  },
  REVIEW_REQUIRED: {
    label: 'Review required',
    bannerClass: 'cp-banner cp-banner-changed',
    lozengeClass: 'cp-lozenge cp-lozenge-changed',
  },
  CANNOT_VERIFY: {
    label: 'Cannot verify',
    bannerClass: 'cp-banner cp-banner-unknown',
    lozengeClass: 'cp-lozenge cp-lozenge-unknown',
  },
};

const VALID_JIRA_KEY = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/i;

function formatTimestamp(iso) {
  if (!iso || typeof iso !== 'string') return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export default function App({
  bridge = { invoke, view, router },
  initialReport = null,
  initialIssueKey = null,
}) {
  const [report, setReport] = useState(initialReport);
  const [issueKey, setIssueKey] = useState(initialIssueKey);
  const [busyAction, setBusyAction] = useState(initialReport ? null : 'loading');
  const [errorMsg, setErrorMsg] = useState(null);
  const [confirmMode, setConfirmMode] = useState(null); // 'replace' | 'delete' | null
  const [showDescriptions, setShowDescriptions] = useState(Boolean(initialReport));
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (bridge.view?.theme?.enable) {
      bridge.view.theme.enable().catch(() => {
        // Fallback CSS variables remain active outside Jira host
      });
    }
  }, [bridge]);

  const runExclusive = useCallback(async (actionName, fn) => {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setBusyAction(actionName);
    setErrorMsg(null);
    try {
      await fn();
    } catch {
      setErrorMsg(
        'Unable to reach the Context Checkpoint Forge resolver. Check your connection or permissions and retry.'
      );
    } finally {
      inFlightRef.current = false;
      setBusyAction(null);
    }
  }, []);

  const loadStatus = useCallback(
    (actionLabel = 'recheck') =>
      runExclusive(actionLabel, async () => {
        const res = await bridge.invoke('getStatus', {});
        if (res?.issueKey) setIssueKey(res.issueKey);
        if (res?.report) {
          setReport(res.report);
        } else {
          setErrorMsg('Received an unexpected response from resolver.');
        }
      }),
    [bridge, runExclusive]
  );

  useEffect(() => {
    loadStatus('loading');
  }, [loadStatus]);

  const handleCaptureNew = () =>
    runExclusive('capture', async () => {
      const res = await bridge.invoke('captureCheckpoint', { confirmReplace: false });
      if (res?.issueKey) setIssueKey(res.issueKey);
      if (res?.ok && res.report) {
        setReport(res.report);
        setConfirmMode(null);
      } else if (res?.errorCode === 'CONFIRM_REPLACE_REQUIRED') {
        setConfirmMode('replace');
      } else {
        if (res?.report) setReport(res.report);
        setErrorMsg('Could not capture a complete checkpoint under your current Jira permissions.');
      }
    });

  const handleConfirmReplace = () =>
    runExclusive('replace', async () => {
      const res = await bridge.invoke('captureCheckpoint', { confirmReplace: true });
      if (res?.issueKey) setIssueKey(res.issueKey);
      if (res?.ok && res.report) {
        setReport(res.report);
        setConfirmMode(null);
      } else {
        if (res?.report) setReport(res.report);
        setConfirmMode(null);
        setErrorMsg('Replacement aborted: current context could not be completely verified.');
      }
    });

  const handleConfirmDelete = () =>
    runExclusive('delete', async () => {
      const res = await bridge.invoke('deleteCheckpoint', {});
      if (res?.issueKey) setIssueKey(res.issueKey);
      if (res?.report) setReport(res.report);
      setConfirmMode(null);
    });

  const handleOpenIssue = (key) => {
    if (!key || !VALID_JIRA_KEY.test(key)) return;
    if (bridge.router?.open) {
      bridge.router.open(`/browse/${encodeURIComponent(key)}`).catch(() => {});
    }
  };

  const activeStatus = report?.status || 'CANNOT_VERIFY';
  const meta = STATUS_META[activeStatus] || STATUS_META.CANNOT_VERIFY;
  const hasBaseline = Boolean(report?.checkpointAt) || (report && report.status !== 'NO_CHECKPOINT' && !report.reasonCodes?.includes('ANCHOR_UNAVAILABLE') && !report.reasonCodes?.includes('UNTRUSTED_CONTEXT'));
  const isBusy = busyAction !== null;
  const liveAnchor = report?.liveView?.anchor || null;
  const liveDeps = report?.liveView?.dependencies || [];

  return (
    <div className="cp-shell" aria-busy={isBusy}>
      <header className="cp-topbar">
        <div className="cp-title-group">
          <h1 className="cp-title">Context Checkpoint</h1>
          {(issueKey || report?.scope?.anchorKey) && (
            <span className="cp-key-pill">{issueKey || report.scope.anchorKey}</span>
          )}
        </div>

        <div className="cp-actions">
          {report?.status === 'NO_CHECKPOINT' ? (
            <button
              type="button"
              className="cp-btn cp-btn-primary"
              disabled={isBusy}
              onClick={handleCaptureNew}
            >
              {busyAction === 'capture' ? 'Capturing…' : 'Capture checkpoint'}
            </button>
          ) : (
            <button
              type="button"
              className="cp-btn cp-btn-primary"
              disabled={isBusy}
              onClick={() => loadStatus('recheck')}
            >
              {busyAction === 'recheck' || busyAction === 'loading' ? 'Checking…' : 'Re-check'}
            </button>
          )}

          {report && report.status !== 'NO_CHECKPOINT' && (
            <>
              <button
                type="button"
                className="cp-btn"
                disabled={isBusy}
                onClick={() => setConfirmMode(confirmMode === 'replace' ? null : 'replace')}
              >
                Replace checkpoint
              </button>
              {hasBaseline && (
                <button
                  type="button"
                  className="cp-btn"
                  disabled={isBusy}
                  onClick={() => setConfirmMode(confirmMode === 'delete' ? null : 'delete')}
                >
                  Delete
                </button>
              )}
            </>
          )}
        </div>
      </header>

      <div className="cp-timestamps">
        <span>Last checked: {formatTimestamp(report?.checkedAt)}</span>
        {report?.checkpointAt && (
          <span>Baseline captured: {formatTimestamp(report.checkpointAt)}</span>
        )}
      </div>

      {errorMsg && (
        <div className="cp-unavailable-box" role="alert">
          <div>{errorMsg}</div>
          <div className="cp-actions">
            <button
              type="button"
              className="cp-btn"
              disabled={isBusy}
              onClick={() => loadStatus('recheck')}
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {confirmMode === 'replace' && (
        <div className="cp-confirm-box" role="region" aria-label="Confirm checkpoint replacement">
          <p className="cp-confirm-text">
            Replace your existing baseline with the current readable fields and direct blocking dependencies? Previous fingerprints will be overwritten.
          </p>
          <div className="cp-actions">
            <button
              type="button"
              className="cp-btn cp-btn-primary"
              disabled={isBusy}
              onClick={handleConfirmReplace}
            >
              {busyAction === 'replace' ? 'Replacing…' : 'Confirm replace'}
            </button>
            <button
              type="button"
              className="cp-btn"
              disabled={isBusy}
              onClick={() => setConfirmMode(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {confirmMode === 'delete' && (
        <div className="cp-confirm-box" role="region" aria-label="Confirm checkpoint deletion">
          <p className="cp-confirm-text">
            Delete your personal checkpoint for this work item?
          </p>
          <div className="cp-actions">
            <button
              type="button"
              className="cp-btn cp-btn-danger"
              disabled={isBusy}
              onClick={handleConfirmDelete}
            >
              {busyAction === 'delete' ? 'Deleting…' : 'Confirm delete'}
            </button>
            <button
              type="button"
              className="cp-btn"
              disabled={isBusy}
              onClick={() => setConfirmMode(null)}
            >
              Cancel
            </button>
          </div>
        </div>
      )}

      {busyAction === 'loading' && !report ? (
        <div className="cp-banner cp-banner-none" role="status" aria-live="polite">
          <span className="cp-lozenge cp-lozenge-none">Loading</span>
          <p className="cp-banner-text">Verifying readable issue context under your Jira permissions…</p>
        </div>
      ) : (
        report && (
          <>
            <section className={meta.bannerClass} role="status" aria-live="polite">
              <div className="cp-banner-header">
                <span className={meta.lozengeClass}>{meta.label}</span>
                {report.reasonCodes?.length > 0 && (
                  <span className="cp-hash">Reason: {report.reasonCodes.join(', ')}</span>
                )}
              </div>
              <p className="cp-banner-text">{report.recommendation}</p>
            </section>

            {report.unavailableNotice && (
              <div className="cp-unavailable-box" role="alert">
                {report.unavailableNotice}
              </div>
            )}

            {liveAnchor && (
              <section className="cp-section" aria-label="Monitored context scope">
                <div className="cp-section-header">
                  <span>Monitored Scope (Personal Baseline)</span>
                  <button
                    type="button"
                    className="cp-btn-link"
                    onClick={() => setShowDescriptions((v) => !v)}
                  >
                    {showDescriptions ? 'Hide live previews' : 'Show live previews'}
                  </button>
                </div>

                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">Task summary</span>
                    <span
                      className={
                        liveAnchor.summaryChanged
                          ? 'cp-lozenge cp-lozenge-changed'
                          : report.status === 'NO_CHECKPOINT'
                          ? 'cp-lozenge cp-lozenge-none'
                          : 'cp-lozenge cp-lozenge-same'
                      }
                    >
                      {liveAnchor.summaryChanged
                        ? 'Changed'
                        : report.status === 'NO_CHECKPOINT'
                        ? 'Live'
                        : 'Matched'}
                    </span>
                  </div>
                  <div className="cp-row-meta">{liveAnchor.summary}</div>
                  {liveAnchor.capturedSummaryFingerprint && (
                    <div className="cp-hash">
                      SHA-256: {liveAnchor.capturedSummaryFingerprint} → {liveAnchor.currentSummaryFingerprint}
                    </div>
                  )}
                </div>

                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">Task description</span>
                    <span
                      className={
                        liveAnchor.descriptionChanged
                          ? 'cp-lozenge cp-lozenge-changed'
                          : report.status === 'NO_CHECKPOINT'
                          ? 'cp-lozenge cp-lozenge-none'
                          : 'cp-lozenge cp-lozenge-same'
                      }
                    >
                      {liveAnchor.descriptionChanged
                        ? 'Changed'
                        : report.status === 'NO_CHECKPOINT'
                        ? 'Live'
                        : 'Matched'}
                    </span>
                  </div>
                  {liveAnchor.capturedDescriptionFingerprint && (
                    <div className="cp-hash">
                      SHA-256: {liveAnchor.capturedDescriptionFingerprint} → {liveAnchor.currentDescriptionFingerprint}
                    </div>
                  )}
                  {showDescriptions && (
                    <pre className="cp-preview">{liveAnchor.descriptionPreview}</pre>
                  )}
                </div>

                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">
                      Direct blocking set ({liveDeps.length}/{report.scope?.maxDependencies ?? 10})
                    </span>
                    <span
                      className={
                        liveAnchor.dependencySetChanged
                          ? 'cp-lozenge cp-lozenge-changed'
                          : report.status === 'CANNOT_VERIFY'
                          ? 'cp-lozenge cp-lozenge-unknown'
                          : report.status === 'NO_CHECKPOINT'
                          ? 'cp-lozenge cp-lozenge-none'
                          : 'cp-lozenge cp-lozenge-same'
                      }
                    >
                      {liveAnchor.dependencySetChanged
                        ? 'Set changed'
                        : report.status === 'CANNOT_VERIFY'
                        ? 'Incomplete'
                        : report.status === 'NO_CHECKPOINT'
                        ? 'Live'
                        : 'Matched'}
                    </span>
                  </div>
                  <div className="cp-row-meta">
                    Covers readable direct &ldquo;blocks / is blocked by&rdquo; links only.
                    {report.scope?.ignoredNonBlockingCount > 0
                      ? ` (${report.scope.ignoredNonBlockingCount} non-blocking link(s) excluded by design.)`
                      : ''}
                  </div>
                </div>

                {liveDeps.map((dep) => {
                  const hasChanges = dep.isNewSinceCheckpoint || dep.changedFields?.length > 0;
                  return (
                    <div className="cp-row" key={dep.id}>
                      <div className="cp-row-top">
                        <span className="cp-row-label">
                          {dep.key ? (
                            <button
                              type="button"
                              className="cp-btn-link"
                              onClick={() => handleOpenIssue(dep.key)}
                            >
                              {dep.key}
                            </button>
                          ) : (
                            <span>Issue #{dep.id}</span>
                          )}
                          <span className="cp-row-meta">({dep.direction})</span>
                          <span className="cp-lozenge cp-lozenge-none">{dep.statusName}</span>
                        </span>

                        <div className="cp-tag-list">
                          {dep.isNewSinceCheckpoint && (
                            <span className="cp-lozenge cp-lozenge-changed">New link</span>
                          )}
                          {dep.changedFields?.map((f) => (
                            <span className="cp-lozenge cp-lozenge-changed" key={f}>
                              {f} changed
                            </span>
                          ))}
                          {!hasChanges && report.status !== 'NO_CHECKPOINT' && (
                            <span className="cp-lozenge cp-lozenge-same">Matched</span>
                          )}
                        </div>
                      </div>
                      <div className="cp-row-meta">{dep.summary}</div>
                      {showDescriptions && (
                        <pre className="cp-preview">{dep.descriptionPreview}</pre>
                      )}
                    </div>
                  );
                })}
              </section>
            )}
          </>
        )
      )}

      <p className="cp-footnote">
        Scope excludes comments, attachments, assignee, labels, and timestamps. Historical raw text is never stored.
      </p>
    </div>
  );
}
