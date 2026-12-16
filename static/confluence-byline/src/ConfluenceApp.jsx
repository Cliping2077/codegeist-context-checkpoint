import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';

const STATUS_BADGE = {
  UNCHANGED: { label: 'Verified Fresh', cls: 'cp-lozenge cp-lozenge-same' },
  REVIEW_REQUIRED: { label: 'Drift Detected', cls: 'cp-lozenge cp-lozenge-changed' },
  CANNOT_VERIFY: { label: 'Cannot Verify', cls: 'cp-lozenge cp-lozenge-unknown' },
  NO_CHECKPOINT: { label: 'No Lock', cls: 'cp-lozenge cp-lozenge-none' },
};

const VALID_JIRA_KEY = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/i;

function formatTime(iso) {
  if (!iso || typeof iso !== 'string') return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export default function ConfluenceApp({
  bridge = { invoke, view, router },
  initialImpact = null,
}) {
  const [impact, setImpact] = useState(initialImpact);
  const [busy, setBusy] = useState(!initialImpact);
  const [errorMsg, setErrorMsg] = useState(null);
  const inFlight = useRef(false);

  useEffect(() => {
    if (bridge.view?.theme?.enable) {
      bridge.view.theme.enable().catch(() => {});
    }
  }, [bridge]);

  const loadImpact = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await bridge.invoke('getPageImpact', {});
      if (res?.ok) {
        setImpact(res);
      } else {
        setErrorMsg(
          'Unable to verify locked Jira baselines under your current Confluence and Jira permissions.'
        );
      }
    } catch {
      setErrorMsg('Unable to reach the Context Checkpoint Confluence resolver.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [bridge]);

  useEffect(() => {
    if (!initialImpact) {
      loadImpact();
    }
  }, [initialImpact, loadImpact]);

  const handleOpenIssue = (key) => {
    if (!key || !VALID_JIRA_KEY.test(key)) return;
    if (bridge.router?.open) {
      bridge.router.open(`/browse/${encodeURIComponent(key)}`).catch(() => {});
    }
  };

  const summary = impact?.summary || {
    activeLocksCount: 0,
    freshCount: 0,
    driftedCount: 0,
    cannotVerifyCount: 0,
    workflowGatesBlockedCount: 0,
  };
  const items = impact?.items || [];

  const heroClass =
    summary.cannotVerifyCount > 0 && summary.driftedCount === 0
      ? 'cp-banner cp-banner-unknown'
      : summary.driftedCount > 0
      ? 'cp-banner cp-banner-changed'
      : summary.activeLocksCount > 0
      ? 'cp-banner cp-banner-same'
      : 'cp-banner cp-banner-none';

  const heroHeadline =
    summary.activeLocksCount === 0
      ? 'No Active Jira Agent Baselines Locked to This Spec'
      : summary.driftedCount > 0
      ? `Blast-Radius Alert: ${summary.driftedCount} Locked Jira Agent Baseline(s) Drifted!`
      : summary.cannotVerifyCount > 0
      ? `${summary.cannotVerifyCount} Linked Baseline(s) Require Permission Verification`
      : `${summary.activeLocksCount} Active Jira Agent Baseline(s) Verified Against This Page`;

  const heroBody =
    summary.activeLocksCount === 0
      ? 'When engineers or coding agents capture a Context Checkpoint on a Jira issue referencing this Confluence page, live lock warnings appear here automatically.'
      : summary.driftedCount > 0
      ? 'Publishing edits to this Confluence specification mutated captured AST section hashes. Linked Jira workflow transitions and CI Merkle gates are held until engineers review and replace their baselines.'
      : summary.cannotVerifyCount > 0
      ? 'One or more locked Jira work items could not be verified under your current asUser() permissions. Context Checkpoint fails closed with zero identifier leakage.'
      : 'All active Jira coding-agent checkpoints linked to this Confluence page match the current page version and structural headings. Editing this page will immediately notify downstream agents.';

  return (
    <div className="cp-conf-shell" aria-busy={busy}>
      <header className="cp-topbar">
        <div className="cp-title-group">
          <h1 className="cp-title">Context Checkpoint · Spec Lock Radar</h1>
          <span className="cp-lozenge cp-lozenge-info">Bidirectional Confluence Guard</span>
        </div>
        <div className="cp-actions">
          <button
            type="button"
            className="cp-btn cp-btn-primary"
            disabled={busy}
            onClick={loadImpact}
          >
            {busy ? 'Verifying Locks…' : 'Re-verify Live Locks'}
          </button>
        </div>
      </header>

      {impact?.checkedAt && (
        <div className="cp-timestamps">
          <span>Last live cross-product check: {formatTime(impact.checkedAt)}</span>
          {impact.pageId && <span>Confluence Page #{impact.pageId}</span>}
        </div>
      )}

      {errorMsg && (
        <div className="cp-unavailable-box" role="alert">
          {errorMsg}
        </div>
      )}

      {busy && !impact ? (
        <div className="cp-banner cp-banner-none" role="status">
          <span className="cp-lozenge cp-lozenge-none">Scanning</span>
          <p className="cp-banner-text">
            Checking active Jira coding-agent checkpoints pinned to this Confluence specification…
          </p>
        </div>
      ) : (
        <>
          <section className={heroClass} role="status" aria-live="polite">
            <div className="cp-banner-header">
              <strong className="cp-hero-heading">{heroHeadline}</strong>
              {summary.workflowGatesBlockedCount > 0 && (
                <span className="cp-lozenge cp-lozenge-changed">
                  {summary.workflowGatesBlockedCount} Jira Transition Gate(s) Blocked
                </span>
              )}
            </div>
            <p className="cp-banner-text">{heroBody}</p>
          </section>

          <section className="cp-kpi-grid cp-kpi-compact" aria-label="Confluence spec lock metrics">
            <div className="cp-kpi-card">
              <span className="cp-kpi-label">Active Agent Locks</span>
              <span className="cp-kpi-value">{summary.activeLocksCount}</span>
            </div>
            <div className="cp-kpi-card cp-kpi-card-same">
              <span className="cp-kpi-label">Verified Fresh</span>
              <span className="cp-kpi-value">{summary.freshCount}</span>
            </div>
            <div className="cp-kpi-card cp-kpi-card-changed">
              <span className="cp-kpi-label">Drifted / Blocked</span>
              <span className="cp-kpi-value">{summary.driftedCount}</span>
            </div>
            <div className="cp-kpi-card cp-kpi-card-unknown">
              <span className="cp-kpi-label">Fail-Closed</span>
              <span className="cp-kpi-value">{summary.cannotVerifyCount}</span>
            </div>
          </section>

          {items.length > 0 && (
            <section className="cp-section" aria-label="Locked Jira work items">
              <div className="cp-section-header">
                <span>Downstream Jira Baselines Pinned to This Spec</span>
                <span className="cp-hash">Strict api.asUser() · Zero Plaintext Index</span>
              </div>

              {items.map((item, idx) => {
                const badge = STATUS_BADGE[item.status] || STATUS_BADGE.CANNOT_VERIFY;
                const versionMoved =
                  item.capturedVersionNumber !== null &&
                  item.liveVersionNumber !== null &&
                  item.capturedVersionNumber !== item.liveVersionNumber;

                return (
                  <div className="cp-row" key={`${item.issueKey || 'restricted'}-${item.slot}-${idx}`}>
                    <div className="cp-row-top">
                      <span className="cp-row-label">
                        {item.issueKey ? (
                          <button
                            type="button"
                            className="cp-btn-link"
                            onClick={() => handleOpenIssue(item.issueKey)}
                          >
                            {item.issueKey}
                          </button>
                        ) : (
                          <span className="cp-row-meta">(Restricted Jira work item)</span>
                        )}
                        <span className="cp-key-pill">slot: {item.slot}</span>
                        {item.statusName && (
                          <span className="cp-lozenge cp-lozenge-none">{item.statusName}</span>
                        )}
                      </span>
                      <div className="cp-tag-list">
                        <span className={badge.cls}>{badge.label}</span>
                        {versionMoved && (
                          <span className="cp-lozenge cp-lozenge-changed">
                            Pinned v{item.capturedVersionNumber} → Live v{item.liveVersionNumber}
                          </span>
                        )}
                        {!versionMoved && item.capturedVersionNumber !== null && (
                          <span className="cp-lozenge cp-lozenge-info">
                            Pinned v{item.capturedVersionNumber}
                          </span>
                        )}
                        {item.workflowGateBlocked && item.status !== 'CANNOT_VERIFY' && (
                          <span className="cp-lozenge cp-lozenge-changed">Workflow Gate Blocked</span>
                        )}
                      </div>
                    </div>

                    <div className="cp-row-meta">{item.summary}</div>

                    {item.driftedSections?.length > 0 && (
                      <div className="cp-diff-list">
                        Mutated Confluence section(s):{' '}
                        {item.driftedSections.map((s) => `"${s}"`).join(', ')}
                      </div>
                    )}

                    {item.receiptId && (
                      <div className="cp-hash">
                        Receipt: {item.receiptId} · Captured {formatTime(item.capturedAt)}
                      </div>
                    )}
                  </div>
                );
              })}
            </section>
          )}
        </>
      )}

      <p className="cp-footnote">
        Reverse lock index stores only numeric entity IDs and version numbers under your salted SHA-256 ownerHash. Zero ticket or page text is persisted.
      </p>
    </div>
  );
}
