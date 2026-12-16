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

async function copyTextSafe(text) {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below
    }
  }
  if (typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.className = 'cp-sr-copy';
    document.body.appendChild(ta);
    ta.select();
    let ok = false;
    try {
      ok = document.execCommand('copy');
    } catch {
      ok = false;
    }
    document.body.removeChild(ta);
    return ok;
  }
  return false;
}

function FreshnessDonut({ percent = 100, hasDrift = false, hasUnknown = false }) {
  const safePct = Math.max(0, Math.min(100, Number(percent) || 0));
  const circumference = 163.36; // 2 * pi * 26
  const filled = ((safePct / 100) * circumference).toFixed(1);
  const arcCls = hasUnknown && safePct < 100
    ? 'cp-ring-arc-unknown'
    : hasDrift || safePct < 100
    ? 'cp-ring-arc-changed'
    : 'cp-ring-arc-same';

  return (
    <svg className="cp-donut-svg" viewBox="0 0 68 68" aria-label={`Freshness ${safePct} percent`}>
      <circle className="cp-ring-track" cx="34" cy="34" r="26" />
      <circle
        className={arcCls}
        cx="34"
        cy="34"
        r="26"
        strokeDasharray={`${filled} ${circumference}`}
        transform="rotate(-90 34 34)"
      />
      <text className="cp-donut-label" x="34" y="34">
        {safePct}%
      </text>
    </svg>
  );
}

export default function ProjectApp({
  bridge = { invoke, view, router },
  initialData = null,
}) {
  const [data, setData] = useState(initialData);
  const [busy, setBusy] = useState(!initialData);
  const [filter, setFilter] = useState('ALL');
  const [searchQuery, setSearchQuery] = useState('');
  const [quickKey, setQuickKey] = useState('');
  const [errorMsg, setErrorMsg] = useState(null);
  const [copiedMsg, setCopiedMsg] = useState(null);
  const [showMarkdown, setShowMarkdown] = useState(false);
  const inFlight = useRef(false);

  useEffect(() => {
    if (bridge.view?.theme?.enable) {
      bridge.view.theme.enable().catch(() => {});
    }
  }, [bridge]);

  const runExclusive = useCallback(async (fn) => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErrorMsg(null);
    try {
      await fn();
    } catch {
      setErrorMsg('Failed to contact the Context Drift Radar Forge resolver.');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  }, []);

  const runSweep = useCallback(
    () =>
      runExclusive(async () => {
        const res = await bridge.invoke('sweepProject', {});
        if (res?.ok) {
          setData(res);
        } else {
          setErrorMsg('Unable to sweep project checkpoints under your current Jira permissions.');
        }
      }),
    [bridge, runExclusive]
  );

  useEffect(() => {
    if (!initialData) {
      runSweep();
    }
  }, [initialData, runSweep]);

  const handleCaptureSingle = (issueKey) =>
    runExclusive(async () => {
      const res = await bridge.invoke('captureIssueFromRadar', {
        issueKey,
        slot: 'default',
        confirmReplace: false,
      });
      if (res?.ok) {
        setData(res);
        setQuickKey('');
        setCopiedMsg(`Captured baseline for ${issueKey} (slot: default).`);
        setTimeout(() => setCopiedMsg(null), 3000);
      } else {
        setErrorMsg(res?.message || `Could not capture baseline for ${issueKey}.`);
      }
    });

  const handleBatchCaptureAll = () => {
    const keys = (data?.untrackedItems || []).map((u) => u.issueKey).filter(Boolean);
    if (keys.length === 0) return;
    runExclusive(async () => {
      const res = await bridge.invoke('batchCaptureUntracked', {
        issueKeys: keys,
        slot: 'default',
      });
      if (res?.ok) {
        setData(res);
        setCopiedMsg(
          `Batch captured ${res.batchCapturedCount ?? keys.length} active project baseline(s).`
        );
        setTimeout(() => setCopiedMsg(null), 3000);
      } else {
        setErrorMsg('Batch capture could not complete under current permissions.');
      }
    });
  };

  const handleOpenIssue = (key) => {
    if (!key || !VALID_JIRA_KEY.test(key)) return;
    if (bridge.router?.open) {
      bridge.router.open(`/browse/${encodeURIComponent(key)}`).catch(() => {});
    }
  };

  const handleCopyReport = async () => {
    if (!data?.markdownReport) return;
    const ok = await copyTextSafe(data.markdownReport);
    if (ok) {
      setCopiedMsg('Copied Sprint Context Readiness Markdown report to clipboard.');
      setTimeout(() => setCopiedMsg(null), 2500);
    } else {
      setShowMarkdown(true);
    }
  };

  const summary = data?.summary;
  const allItems = data?.items || [];
  const untrackedItems = data?.untrackedItems || [];
  const queryNorm = searchQuery.trim().toLowerCase();
  const filteredItems = allItems.filter((it) => {
    if (filter !== 'ALL' && it.status !== filter) return false;
    if (!queryNorm) return true;
    const hay = [
      it.issueKey || '',
      it.summary || '',
      it.slot || '',
      it.receiptId || '',
      ...(it.structuralSectionChanges || []),
    ]
      .join(' ')
      .toLowerCase();
    return hay.includes(queryNorm);
  });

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
          {untrackedItems.length > 0 && (
            <button
              type="button"
              className="cp-btn"
              disabled={busy}
              onClick={handleBatchCaptureAll}
            >
              Batch Capture {untrackedItems.length} Untracked
            </button>
          )}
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
            Verifies tracked Jira issues, parent/subtasks, direct blockers, and linked Confluence AST specs in parallel.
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
          <div className="cp-kpi-card cp-kpi-card-hero">
            <FreshnessDonut
              percent={summary.freshnessRatePercent}
              hasDrift={summary.reviewRequiredCount > 0}
              hasUnknown={summary.cannotVerifyCount > 0}
            />
            <div className="cp-kpi-stack">
              <span className="cp-kpi-label">Sprint Freshness</span>
              <span className="cp-kpi-value">{summary.totalTracked} Tracked</span>
              <span className="cp-row-meta">
                {untrackedItems.length} untracked discovered via JQL
              </span>
            </div>
          </div>
          <div className="cp-kpi-card cp-kpi-card-same">
            <span className="cp-kpi-label">Verified Fresh</span>
            <span className="cp-kpi-value">{summary.unchangedCount}</span>
            <span className="cp-row-meta">Merkle roots matched · Workflow &amp; CI Ready</span>
          </div>
          <div className="cp-kpi-card cp-kpi-card-changed">
            <span className="cp-kpi-label">Review Required (Drifted)</span>
            <span className="cp-kpi-value">{summary.reviewRequiredCount}</span>
            <span className="cp-row-meta">ADF section, hierarchy, blocker, or Confluence drift</span>
          </div>
          <div className="cp-kpi-card cp-kpi-card-unknown">
            <span className="cp-kpi-label">Cannot Verify / Expired</span>
            <span className="cp-kpi-value">{summary.cannotVerifyCount}</span>
            <span className="cp-row-meta">Fail-closed asUser() permission or TTL guard</span>
          </div>
        </section>
      )}

      <div className="cp-slotbar" role="toolbar" aria-label="Filter and quick capture">
        <div className="cp-slot-pills">
          <input
            type="text"
            className="cp-search-input"
            placeholder="Search issue, slot, section, or receipt…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search tracked checkpoints"
          />
          <span className="cp-row-meta">Filter:</span>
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

        <div className="cp-actions">
          <input
            type="text"
            className="cp-input"
            placeholder={summary?.projectKey ? `${summary.projectKey}-1` : 'PROJ-1'}
            value={quickKey}
            onChange={(e) => setQuickKey(e.target.value)}
            aria-label="Quick capture issue key"
          />
          <button
            type="button"
            className="cp-btn"
            disabled={busy || !VALID_JIRA_KEY.test(quickKey.trim())}
            onClick={() => handleCaptureSingle(quickKey.trim().toUpperCase())}
          >
            Quick Capture Baseline
          </button>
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
              <th>Tracked Work Item</th>
              <th>Slot</th>
              <th>Verification State</th>
              <th>Connected Graph</th>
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
                  No tracked checkpoints match this filter yet. Capture any discovered project issue below in one click, or use{' '}
                  <code>capture-context-checkpoint</code> via Rovo MCP.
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
                        {it.blockingCount} blocker(s) · {it.subtaskCount || 0} subtask(s) · {it.confluenceCount} Confluence spec(s)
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

      {untrackedItems.length > 0 && (
        <section className="cp-section" aria-label="Discovered untracked project work items">
          <div className="cp-section-header">
            <span>Discovered Active Project Work Items (No Baseline Yet: {untrackedItems.length})</span>
            <span className="cp-hash">Live JQL Auto-Discovery via asUser()</span>
          </div>
          {untrackedItems.map((u) => (
            <div className="cp-row" key={u.anchorId}>
              <div className="cp-row-top">
                <span className="cp-row-label">
                  <button
                    type="button"
                    className="cp-btn-link"
                    onClick={() => handleOpenIssue(u.issueKey)}
                  >
                    {u.issueKey}
                  </button>
                  {u.statusName && (
                    <span className="cp-lozenge cp-lozenge-none">{u.statusName}</span>
                  )}
                  {u.parentKey && (
                    <span className="cp-row-meta">(Parent: {u.parentKey})</span>
                  )}
                  <span className="cp-row-meta">
                    · {u.blockingCount} blocker(s) · {u.subtaskCount} subtask(s)
                  </span>
                </span>
                <button
                  type="button"
                  className="cp-btn"
                  disabled={busy}
                  onClick={() => handleCaptureSingle(u.issueKey)}
                >
                  Capture Baseline
                </button>
              </div>
              <div className="cp-row-meta">{u.summary}</div>
            </div>
          ))}
        </section>
      )}

      <p className="cp-footnote">
        Privacy invariant: Project Drift Radar stores only numeric issue IDs and slot timestamps in Forge KVS. Live summaries and statuses are fetched on demand via asUser(); restricted items never leak historical titles.
      </p>
    </div>
  );
}
