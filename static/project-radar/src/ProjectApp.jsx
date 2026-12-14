import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';

const STATUS_BADGE = {
  UNCHANGED: { label: 'Unchanged', cls: 'cp-lozenge cp-lozenge-same' },
  REVIEW_REQUIRED: { label: 'Review required', cls: 'cp-lozenge cp-lozenge-changed' },
  CANNOT_VERIFY: { label: 'Cannot verify', cls: 'cp-lozenge cp-lozenge-unknown' },
  NO_CHECKPOINT: { label: 'No checkpoint', cls: 'cp-lozenge cp-lozenge-none' },
};

const VALID_JIRA_KEY = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/i;

function formatTime(iso) {
  if (!iso || typeof iso !== 'string') return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

export default function ProjectApp({
  bridge = { invoke, view, router },
  initialData = null,
}) {
  const [data, setData] = useState(initialData);
  const [busy, setBusy] = useState(!initialData);
  const [filter, setFilter] = useState('ALL'); // 'ALL' | 'REVIEW_REQUIRED' | 'CANNOT_VERIFY' | 'UNCHANGED'
  const [errorMsg, setErrorMsg] = useState(null);
  const [copiedMsg, setCopiedMsg] = useState(null);
  const [showMarkdown, setShowMarkdown] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    if (bridge.view?.theme?.enable) {
      bridge.view.theme.enable().catch(() => {});
    }
  }, [bridge]);

  const runSweep = useCallback(async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await bridge.invoke('sweepProject', {});
      if (res?.ok) {
        setData(res);
      } else {
        setErrorMsg('Unable to sweep project checkpoints under your current Jira permissions.');
      }
    } catch {
      setErrorMsg('Failed to contact the Context Drift Radar Forge resolver.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, [bridge]);

  useEffect(() => {
    if (!initialData) {
      runSweep();
    }
  }, [initialData, runSweep]);

  const handleOpenIssue = (key) => {
    if (!key || !VALID_JIRA_KEY.test(key)) return;
    if (bridge.router?.open) {
      bridge.router.open(`/browse/${encodeURIComponent(key)}`).catch(() => {});
    }
  };

  const handleCopyReport = async () => {
    if (!data?.markdownReport) return;
    try {
      await navigator.clipboard.writeText(data.markdownReport);
      setCopiedMsg('Copied Sprint Context Readiness Markdown report to clipboard.');
      setTimeout(() => setCopiedMsg(null), 2500);
    } catch {
      setShowMarkdown(true);
    }
  };

  const summary = data?.summary;
  const allItems = data?.items || [];
  const filteredItems =
    filter === 'ALL' ? allItems : allItems.filter((it) => it.status === filter);

  return (
    <div className="cp-radar-shell" aria-busy={busy}>
      <header className="cp-topbar">
        <div className="cp-title-group">
          <h1 className="cp-radar-title">Context Drift Radar</h1>
          {summary?.projectKey && <span className="cp-key-pill">Project: {summary.projectKey}</span>}
          <span className="cp-lozenge cp-lozenge-info">Personal Scope (asUser)</span>
        </div>

        <div className="cp-actions">
          <button
            type="button"
            className="cp-btn cp-btn-primary"
            disabled={busy}
            onClick={runSweep}
          >
            {busy ? 'Sweeping Live Context…' : 'Sweep & Re-verify All'}
          </button>
          <button
            type="button"
            className="cp-btn"
            disabled={!data?.markdownReport}
            onClick={handleCopyReport}
          >
            Copy Readiness Report
          </button>
          <button
            type="button"
            className="cp-btn"
            disabled={!data?.markdownReport}
            onClick={() => setShowMarkdown((v) => !v)}
          >
            {showMarkdown ? 'Hide Markdown' : 'Preview Markdown'}
          </button>
        </div>
      </header>

      {summary && (
        <div className="cp-timestamps">
          <span>Last live sweep: {formatTime(summary.sweptAt)}</span>
          <span>
            Verifies every tracked Jira issue, direct blocking dependency, and linked Confluence spec in real time.
          </span>
        </div>
      )}

      {errorMsg && (
        <div className="cp-unavailable-box" role="alert">
          {errorMsg}
        </div>
      )}

      {copiedMsg && (
        <div className="cp-banner cp-banner-same" role="status">
          <p className="cp-banner-text">{copiedMsg}</p>
        </div>
      )}

      {summary && (
        <section className="cp-kpi-grid" aria-label="Project context health summary">
          <div className="cp-kpi-card">
            <span className="cp-kpi-label">Active Checkpoints</span>
            <span className="cp-kpi-value">{summary.totalTracked}</span>
            <span className="cp-row-meta">Across named agent &amp; dev slots</span>
          </div>
          <div className="cp-kpi-card">
            <span className="cp-kpi-label">Verified Fresh</span>
            <span className="cp-kpi-value">{summary.unchangedCount}</span>
            <span className="cp-row-meta">Freshness rate: {summary.freshnessRatePercent}%</span>
          </div>
          <div className="cp-kpi-card">
            <span className="cp-kpi-label">Review Required (Drifted)</span>
            <span className="cp-kpi-value">{summary.reviewRequiredCount}</span>
            <span className="cp-row-meta">Spec, ADF section, blocker, or Confluence drift</span>
          </div>
          <div className="cp-kpi-card">
            <span className="cp-kpi-label">Cannot Verify / Expired</span>
            <span className="cp-kpi-value">{summary.cannotVerifyCount}</span>
            <span className="cp-row-meta">Fail-closed permission or TTL guard</span>
          </div>
        </section>
      )}

      <div className="cp-slotbar" role="toolbar" aria-label="Filter checkpoints by verification state">
        <span className="cp-row-meta">Filter by state:</span>
        <div className="cp-slot-pills">
          {[
            ['ALL', `All (${allItems.length})`],
            ['REVIEW_REQUIRED', `Review Required (${summary?.reviewRequiredCount ?? 0})`],
            ['CANNOT_VERIFY', `Cannot Verify (${summary?.cannotVerifyCount ?? 0})`],
            ['UNCHANGED', `Unchanged (${summary?.unchangedCount ?? 0})`],
          ].map(([code, label]) => (
            <button
              key={code}
              type="button"
              className={filter === code ? 'cp-slot-btn cp-slot-btn-active' : 'cp-slot-btn'}
              onClick={() => setFilter(code)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      {showMarkdown && data?.markdownReport && (
        <section className="cp-section">
          <div className="cp-section-header">
            <span>Sprint / Release Context Readiness Report (Markdown)</span>
          </div>
          <div className="cp-row">
            <pre className="cp-preview">{data.markdownReport}</pre>
          </div>
        </section>
      )}

      <div className="cp-table-wrap">
        <table className="cp-table">
          <thead>
            <tr>
              <th>Work Item</th>
              <th>Slot</th>
              <th>Verification State</th>
              <th>Connected Scope</th>
              <th>Detected Drift / Fail-Closed Reason</th>
              <th>Merkle Receipt</th>
            </tr>
          </thead>
          <tbody>
            {busy && !data ? (
              <tr>
                <td colSpan={6}>Sweeping tracked project checkpoints under your permissions…</td>
              </tr>
            ) : filteredItems.length === 0 ? (
              <tr>
                <td colSpan={6}>
                  No checkpoints match this filter. Capture checkpoints from any Jira issue panel or via the{' '}
                  <code>capture-context-checkpoint</code> Rovo MCP tool.
                </td>
              </tr>
            ) : (
              filteredItems.map((it, idx) => {
                const badge = STATUS_BADGE[it.status] || STATUS_BADGE.CANNOT_VERIFY;
                return (
                  <tr key={`${it.issueKey || 'restricted'}-${it.slot}-${idx}`}>
                    <td>
                      <div className="cp-row-label">
                        {it.issueKey ? (
                          <button
                            type="button"
                            className="cp-btn-link"
                            onClick={() => handleOpenIssue(it.issueKey)}
                          >
                            {it.issueKey}
                          </button>
                        ) : (
                          <span className="cp-key-pill">Restricted</span>
                        )}
                        {it.statusName && (
                          <span className="cp-lozenge cp-lozenge-none">{it.statusName}</span>
                        )}
                      </div>
                      <div className="cp-row-meta">{it.summary}</div>
                    </td>
                    <td>
                      <span className="cp-key-pill">{it.slot}</span>
                      <div className="cp-row-meta">{formatTime(it.capturedAt)}</div>
                    </td>
                    <td>
                      <span className={badge.cls}>{badge.label}</span>
                    </td>
                    <td>
                      <div className="cp-row-meta">
                        {it.blockingCount} blocker(s) · {it.confluenceCount} Confluence spec(s)
                      </div>
                    </td>
                    <td>
                      {it.changes?.length > 0 ? (
                        <div className="cp-tag-list">
                          {it.changes.map((c, cIdx) => (
                            <span className="cp-lozenge cp-lozenge-changed" key={cIdx}>
                              {c.sourceKey ? `${c.sourceKey}: ` : ''}
                              {c.detail || `${c.field} changed`}
                            </span>
                          ))}
                        </div>
                      ) : it.reasonCodes?.length > 0 ? (
                        <span className="cp-hash">{it.reasonCodes.join(', ')}</span>
                      ) : (
                        <span className="cp-row-meta">All scoped fingerprints match</span>
                      )}
                      {it.structuralSectionChanges?.length > 0 && (
                        <div className="cp-row-meta">
                          ADF sections: {it.structuralSectionChanges.join(', ')}
                        </div>
                      )}
                    </td>
                    <td>
                      <span className="cp-hash">{it.receiptId || '—'}</span>
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <p className="cp-footnote">
        Privacy invariant: Project Drift Radar stores only numeric issue IDs and slot timestamps in Forge KVS. Live summaries and statuses are fetched on demand via asUser(); restricted items never leak historical titles.
      </p>
    </div>
  );
}
