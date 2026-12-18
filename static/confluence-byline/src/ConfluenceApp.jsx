// Human-First Editorial Confluence Spec Lock Radar (Strict 4/8px Grid · Zero Inline Styles)
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';

function cannotVerifyBadgeLabel(reasonCodes = []) {
  const codes = Array.isArray(reasonCodes) ? reasonCodes : [];
  if (codes.includes('EXPIRED_BASELINE')) return 'Expired (>30d)';
  if (
    codes.includes('FIELD_SIZE_EXCEEDED') ||
    codes.includes('DEPENDENCY_LIMIT_EXCEEDED') ||
    codes.includes('SUBTASK_LIMIT_EXCEEDED') ||
    codes.includes('CONFLUENCE_LIMIT_EXCEEDED')
  ) {
    return 'Limit exceeded';
  }
  if (codes.includes('TRANSIENT_API_ERROR')) return 'API timeout';
  if (codes.includes('CONCURRENT_MODIFICATION')) return 'Concurrent edit';
  if (codes.includes('INVALID_BASELINE')) return 'Invalid baseline';
  return 'Restricted';
}

const VALID_JIRA_KEY = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/i;

function formatRelativeUtc(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const utcShort = new Date(ms).toISOString().slice(11, 16) + ' UTC';
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return `just now (${utcShort})`;
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago (${utcShort})`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago (${utcShort})`;
  return `${new Date(ms).toISOString().slice(0, 10)} ${utcShort}`;
}

export default function ConfluenceApp({
  bridge = { invoke, view, router },
  initialImpact = null,
}) {
  const [impact, setImpact] = useState(initialImpact);
  const [busy, setBusy] = useState(!initialImpact);
  const [errorMsg, setErrorMsg] = useState(null);
  const inFlight = useRef(false);
  const lastSyncRef = useRef(0);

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
        setErrorMsg('Unable to check linked Jira baselines under your current permissions.');
      }
    } catch {
      setErrorMsg('Unable to reach the Context Checkpoint resolver.');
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

  useEffect(() => {
    if (initialImpact || typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    const silentSync = async () => {
      if (document.visibilityState === 'hidden' || inFlight.current) return;
      const now = Date.now();
      if (now - lastSyncRef.current < 2500) return;
      lastSyncRef.current = now;
      try {
        const res = await bridge.invoke('getPageImpact', {});
        if (res?.ok) setImpact(res);
      } catch {
        // Ignore background sync blip
      }
    };
    window.addEventListener('focus', silentSync);
    document.addEventListener('visibilitychange', silentSync);
    return () => {
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', silentSync);
    };
  }, [bridge, initialImpact]);

  const handleOpenIssue = (key) => {
    if (!key || !VALID_JIRA_KEY.test(key)) return;
    if (bridge.router?.open) {
      bridge.router
        .open({ target: 'issue', issueKey: key })
        .catch(() => bridge.router.open(`/browse/${encodeURIComponent(key)}`).catch(() => {}));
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

  const heroBannerClass =
    summary.cannotVerifyCount > 0 && summary.driftedCount === 0
      ? 'cp-v7-hero cp-banner-unknown'
      : summary.driftedCount > 0
      ? 'cp-v7-hero cp-banner-changed'
      : summary.activeLocksCount > 0
      ? 'cp-v7-hero cp-banner-same'
      : 'cp-v7-hero cp-banner-none';

  const specDriftedCount =
    items.length === 0 && summary.driftedCount > 0
      ? summary.driftedCount
      : items.filter(
          (it) =>
            it.specDrifted ||
            it.unlinkedFromIssue ||
            it.driftedSections?.length > 0 ||
            (it.capturedVersionNumber !== null &&
              it.liveVersionNumber !== null &&
              it.capturedVersionNumber !== it.liveVersionNumber)
        ).length;
  const hasNonPermissionUnknown = items.some(
    (it) =>
      it.status === 'CANNOT_VERIFY' &&
      Array.isArray(it.reasonCodes) &&
      it.reasonCodes.some(
        (c) =>
          c !== 'ANCHOR_UNAVAILABLE' &&
          c !== 'SOURCE_UNAVAILABLE' &&
          c !== 'CONFLUENCE_SOURCE_UNAVAILABLE' &&
          c !== 'UNTRUSTED_CONTEXT'
      )
  );
  const heroTitle =
    summary.activeLocksCount === 0
      ? 'No coding agents locked to this page'
      : summary.driftedCount > 0 && specDriftedCount > 0
      ? `Blast-Radius Alert · ${summary.driftedCount} coding agent${summary.driftedCount === 1 ? '' : 's'} behind this page`
      : summary.driftedCount > 0
      ? `Downstream Jira Drift · ${summary.driftedCount} linked work item${summary.driftedCount === 1 ? '' : 's'} paused`
      : summary.cannotVerifyCount > 0 && hasNonPermissionUnknown
      ? `${summary.cannotVerifyCount} linked baseline${summary.cannotVerifyCount === 1 ? '' : 's'} require verification`
      : summary.cannotVerifyCount > 0
      ? `${summary.cannotVerifyCount} linked work item${summary.cannotVerifyCount === 1 ? '' : 's'} restricted`
      : `${summary.activeLocksCount} coding agent${summary.activeLocksCount === 1 ? '' : 's'} locked to this version`;

  const heroSub =
    summary.activeLocksCount === 0
      ? 'When an engineer locks a Jira issue linked to this page, live warnings appear here automatically.'
      : summary.driftedCount > 0 && specDriftedCount > 0
      ? 'Edits to this page (or unlinked spec references) changed requirements a coding agent is relying on. Affected Jira transitions are paused until reviewed.'
      : summary.driftedCount > 0
      ? 'This Confluence page version still matches, while linked Jira fields or blocking dependencies drifted. Affected Jira transitions are paused until reviewed.'
      : summary.cannotVerifyCount > 0 && hasNonPermissionUnknown
      ? 'One or more linked Jira baselines expired (>30d TTL), exceeded deterministic bounds, or hit a temporary API error.'
      : summary.cannotVerifyCount > 0
      ? 'One or more linked Jira items cannot be verified under your permissions.'
      : 'All active Jira locks match this page version. Editing this page will immediately notify downstream work.';

  return (
    <div className="cp-v7-shell" aria-busy={busy}>
      <header className="cp-v7-header">
        <div className="cp-v7-brand cp-v7-brand-baseline">
          <h1 className="cp-v7-h1">Spec Lock Radar</h1>
          {impact?.pageId && <span className="cp-v7-meta-line">Page #{impact.pageId}</span>}
          {impact?.checkedAt && (
            <span className="cp-v7-meta-line">Checked {formatRelativeUtc(impact.checkedAt)}</span>
          )}
        </div>
        <button
          type="button"
          className="cp-btn"
          disabled={busy}
          onClick={loadImpact}
        >
          {busy ? 'Checking…' : 'Refresh'}
        </button>
      </header>

      {errorMsg && (
        <div className="cp-unavailable-box" role="alert">
          {errorMsg}
        </div>
      )}

      {busy && !impact ? (
        <div className="cp-banner cp-banner-none" role="status">
          <p className="cp-banner-text">Checking active Jira locks referencing this page…</p>
        </div>
      ) : (
        <>
          <section className={heroBannerClass} role="status" aria-live="polite">
            <div className="cp-v7-hero-copy">
              <div className="cp-v7-hero-title-row">
                <h2 className="cp-v7-hero-title">{heroTitle}</h2>
                {summary.workflowGatesBlockedCount > 0 && (
                  <span className="cp-lozenge cp-lozenge-changed">
                    {summary.workflowGatesBlockedCount} Jira gate{summary.workflowGatesBlockedCount === 1 ? '' : 's'} paused
                  </span>
                )}
              </div>
              <p className="cp-v7-hero-sub">{heroSub}</p>
            </div>
          </section>

          {items.length > 0 && (
            <section className="cp-v7-section" aria-label="Affected Jira work items">
              <div className="cp-v7-kicker">Linked Jira work items</div>
              <div className="cp-v7-list">
                {items.map((item, idx) => {
                  const versionMoved =
                    item.capturedVersionNumber !== null &&
                    item.liveVersionNumber !== null &&
                    item.capturedVersionNumber !== item.liveVersionNumber;
                  const dotCls =
                    item.status === 'UNCHANGED'
                      ? 'cp-dot cp-dot-same cp-v7-item-dot'
                      : item.status === 'REVIEW_REQUIRED'
                      ? 'cp-dot cp-dot-changed cp-v7-item-dot'
                      : 'cp-dot cp-dot-unknown cp-v7-item-dot';

                  const detailParts = [];
                  if (item.driftedSections?.length > 0) {
                    detailParts.push(`Changed: ${item.driftedSections.join(', ')}`);
                  }
                  if (item.workflowGateBlocked && item.status !== 'CANNOT_VERIFY') {
                    detailParts.push('Jira transition paused');
                  }
                  if (item.slot) {
                    const scopePrefix =
                      item.slot === 'default' || item.slot.startsWith('personal')
                        ? 'Personal'
                        : 'Team';
                    detailParts.push(`${scopePrefix}: ${item.slot}`);
                  }
                  if (item.capturedAt) {
                    const formatted = formatRelativeUtc(item.capturedAt);
                    if (formatted) detailParts.push(`Locked ${formatted}`);
                  }

                  return (
                    <div
                      className="cp-v7-item"
                      key={`${item.issueKey || 'restricted'}-${item.slot}-${idx}`}
                    >
                      <div className="cp-v7-item-left">
                        <span className={dotCls} />
                        <div className="cp-v7-item-body">
                          <div className="cp-v7-item-title">
                            {item.issueKey ? (
                              <button
                                type="button"
                                className="cp-btn-link"
                                onClick={() => handleOpenIssue(item.issueKey)}
                              >
                                {item.issueKey}
                              </button>
                            ) : (
                              <span>Restricted Jira work item</span>
                            )}
                            <span>{item.summary}</span>
                          </div>
                          {detailParts.length > 0 && (
                            <div className="cp-v7-item-sub">{detailParts.join(' · ')}</div>
                          )}
                        </div>
                      </div>
                      <div className="cp-v7-item-right">
                        {item.status === 'CANNOT_VERIFY' ? (
                          <span className="cp-lozenge cp-lozenge-unknown">
                            {cannotVerifyBadgeLabel(item.reasonCodes)}
                          </span>
                        ) : item.unlinkedFromIssue ? (
                          <span className="cp-lozenge cp-lozenge-changed">
                            Spec unlinked (was v{item.capturedVersionNumber ?? '?'})
                          </span>
                        ) : versionMoved || item.specDrifted ? (
                          <span className="cp-lozenge cp-lozenge-changed">
                            {versionMoved
                              ? `Pinned v${item.capturedVersionNumber} → Live v${item.liveVersionNumber}`
                              : `v${item.liveVersionNumber ?? item.capturedVersionNumber} · Spec updated`}
                          </span>
                        ) : item.status === 'REVIEW_REQUIRED' ? (
                          <span className="cp-lozenge cp-lozenge-changed">
                            v{item.liveVersionNumber ?? item.capturedVersionNumber} · Jira drifted
                          </span>
                        ) : (
                          <span className="cp-lozenge cp-lozenge-same">
                            v{item.liveVersionNumber ?? item.capturedVersionNumber} · Matched
                          </span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}
        </>
      )}

      <div className="cp-v7-meta-line">
        <span>Zero confidential prose stored · Checked live under your permissions</span>
      </div>
    </div>
  );
}
