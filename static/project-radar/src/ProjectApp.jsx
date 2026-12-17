// v7.0 Human-First Linear-Style Project Context Drift Radar (Strict 4/8px Grid · Zero Inline Styles)
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';

const STATUS_META = {
  UNCHANGED: { label: 'Up to date', cls: 'cp-lozenge cp-lozenge-same', dot: 'cp-dot cp-dot-same' },
  REVIEW_REQUIRED: { label: 'Needs review', cls: 'cp-lozenge cp-lozenge-changed', dot: 'cp-dot cp-dot-changed' },
  CANNOT_VERIFY: { label: 'Restricted', cls: 'cp-lozenge cp-lozenge-unknown', dot: 'cp-dot cp-dot-unknown' },
  NO_CHECKPOINT: { label: 'Unlocked', cls: 'cp-lozenge cp-lozenge-none', dot: 'cp-dot cp-dot-none' },
};

const VALID_JIRA_KEY = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/i;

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
    ta.className = 'cp-sr-copy';
    document.body.appendChild(ta);
    ta.select();
    try {
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch {
      document.body.removeChild(ta);
    }
  }
  return false;
}

function FreshnessDonut({ percent = 0, hasDrift = false, hasUnknown = false }) {
  const safePct = Math.max(0, Math.min(100, Number(percent) || 0));
  const r = 20;
  const circ = 2 * Math.PI * r;
  const dash = (safePct / 100) * circ;
  const arcClass =
    safePct === 100
      ? 'cp-ring-arc-same'
      : hasUnknown && !hasDrift && safePct === 0
      ? 'cp-ring-arc-unknown'
      : hasDrift
      ? 'cp-ring-arc-changed'
      : 'cp-ring-arc-same';

  return (
    <svg className="cp-ring-svg" viewBox="0 0 56 56" role="img" aria-label={`Freshness ${safePct}%`}>
      <circle cx="28" cy="28" r={r} className="cp-ring-track" />
      <circle
        cx="28"
        cy="28"
        r={r}
        className={arcClass}
        strokeDasharray={`${dash.toFixed(1)} ${circ.toFixed(1)}`}
        transform="rotate(-90 28 28)"
      />
      <text x="28" y="28" className="cp-ring-label">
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
  const lastSyncRef = useRef(0);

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
        setErrorMsg('Unable to sweep project checkpoints under your current permissions.');
      }
    } catch {
      setErrorMsg('Unable to reach the Project Drift Radar resolver.');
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

  useEffect(() => {
    if (initialData || typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    const silentSync = async () => {
      if (document.visibilityState === 'hidden' || inFlight.current) return;
      const now = Date.now();
      if (now - lastSyncRef.current < 2500) return;
      lastSyncRef.current = now;
      try {
        const res = await bridge.invoke('sweepProject', {});
        if (res?.ok) setData(res);
      } catch {
        // Ignore transient background sweep error
      }
    };
    window.addEventListener('focus', silentSync);
    document.addEventListener('visibilitychange', silentSync);
    return () => {
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', silentSync);
    };
  }, [bridge, initialData]);

  const handleQuickCapture = async (e) => {
    e.preventDefault();
    const cleaned = quickKey.trim().toUpperCase();
    if (!VALID_JIRA_KEY.test(cleaned) || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await bridge.invoke('captureIssueFromRadar', {
        issueKey: cleaned,
        slot: 'default',
      });
      if (res?.ok) {
        setQuickKey('');
        inFlight.current = false;
        await runSweep();
      } else {
        setErrorMsg(`Could not lock ${cleaned} (${res?.errorCode || 'unavailable'}).`);
        inFlight.current = false;
        setBusy(false);
      }
    } catch {
      setErrorMsg(`Could not lock ${cleaned}.`);
      inFlight.current = false;
      setBusy(false);
    }
  };

  const handleBatchCaptureAll = async () => {
    const keys = (data?.untrackedItems || []).map((u) => u.issueKey).filter(Boolean);
    if (!keys.length || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await bridge.invoke('batchCaptureUntracked', {
        issueKeys: keys,
        slot: 'default',
      });
      if (res?.ok) {
        setCopiedMsg(`Locked ${res.capturedCount} active issues in this project.`);
        setTimeout(() => setCopiedMsg(null), 3000);
        inFlight.current = false;
        await runSweep();
      } else {
        setErrorMsg('Batch lock failed under your current permissions.');
        inFlight.current = false;
        setBusy(false);
      }
    } catch {
      setErrorMsg('Batch lock failed.');
      inFlight.current = false;
      setBusy(false);
    }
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
      setCopiedMsg('Copied sprint readiness report to clipboard.');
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
    <div className="cp-v7-radar" aria-busy={busy}>
      <header className="cp-v7-header">
        <div className="cp-v7-brand">
          <h1 className="cp-v7-h1-lg">Context Drift Radar</h1>
          {summary?.projectKey && <span className="cp-key-pill">Project: {summary.projectKey}</span>}
        </div>
        <div className="cp-actions">
          <button
            type="button"
            className="cp-btn cp-btn-primary"
            disabled={busy}
            onClick={runSweep}
          >
            {busy ? 'Checking…' : 'Refresh all'}
          </button>
          {untrackedItems.length > 0 && (
            <button
              type="button"
              className="cp-btn"
              disabled={busy}
              onClick={handleBatchCaptureAll}
            >
              Lock {untrackedItems.length} untracked
            </button>
          )}
          <button
            type="button"
            className="cp-btn"
            disabled={!data?.markdownReport}
            onClick={handleCopyReport}
          >
            Copy report
          </button>
        </div>
      </header>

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
        <section className="cp-v7-stat-bar" aria-label="Project context health summary">
          <FreshnessDonut
            percent={summary.freshnessRatePercent}
            hasDrift={summary.reviewRequiredCount > 0}
            hasUnknown={summary.cannotVerifyCount > 0}
          />
          <div className="cp-v7-stat-group">
            <div className="cp-v7-stat">
              <span className="cp-v7-stat-num">{summary.totalTracked}</span>
              <span className="cp-v7-stat-lbl">Tracked issues</span>
            </div>
            <div className="cp-v7-stat">
              <span className="cp-v7-stat-num">{summary.unchangedCount}</span>
              <span className="cp-v7-stat-lbl">
                <span className="cp-dot cp-dot-same" /> Up to date
              </span>
            </div>
            <div className="cp-v7-stat">
              <span className="cp-v7-stat-num">{summary.reviewRequiredCount}</span>
              <span className="cp-v7-stat-lbl">
                <span className="cp-dot cp-dot-changed" /> Needs review
              </span>
            </div>
            <div className="cp-v7-stat">
              <span className="cp-v7-stat-num">{summary.cannotVerifyCount}</span>
              <span className="cp-v7-stat-lbl">
                <span className="cp-dot cp-dot-unknown" /> Restricted
              </span>
            </div>
          </div>
        </section>
      )}

      <div className="cp-v7-toolbar" role="toolbar" aria-label="Filter and lock">
        <div className="cp-v7-toolbar-left">
          <div className="cp-v7-seg">
            {[
              ['ALL', `All (${allItems.length})`],
              ['REVIEW_REQUIRED', `Needs review (${summary?.reviewRequiredCount ?? 0})`],
              ['CANNOT_VERIFY', `Restricted (${summary?.cannotVerifyCount ?? 0})`],
              ['UNCHANGED', `Up to date (${summary?.unchangedCount ?? 0})`],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                className={filter === key ? 'cp-v7-seg-btn cp-v7-seg-active' : 'cp-v7-seg-btn'}
                onClick={() => setFilter(key)}
              >
                {label}
              </button>
            ))}
          </div>
          <input
            type="text"
            className="cp-search-input"
            placeholder="Filter issues…"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            aria-label="Search tracked checkpoints"
          />
        </div>

        <form className="cp-actions" onSubmit={handleQuickCapture}>
          <input
            type="text"
            className="cp-input"
            placeholder={summary?.projectKey ? `${summary.projectKey}-12` : 'PROJ-12'}
            value={quickKey}
            onChange={(e) => setQuickKey(e.target.value)}
            aria-label="Issue key to lock"
          />
          <button
            type="submit"
            className="cp-btn"
            disabled={busy || !VALID_JIRA_KEY.test(quickKey.trim())}
          >
            Lock issue
          </button>
        </form>
      </div>

      {showMarkdown && data?.markdownReport && (
        <pre className="cp-preview">{data.markdownReport}</pre>
      )}

      {busy && !data ? (
        <div className="cp-banner cp-banner-none" role="status">
          <p className="cp-banner-text">Checking tracked issues in this project…</p>
        </div>
      ) : filteredItems.length === 0 ? (
        <div className="cp-banner cp-banner-none">
          <p className="cp-banner-text">
            {allItems.length === 0
              ? 'No issues locked in this project yet. Open any issue or enter a key above to start.'
              : 'No issues match your current filter.'}
          </p>
        </div>
      ) : (
        <section className="cp-v7-section" aria-label="Tracked issues">
          <div className="cp-v7-list">
            {filteredItems.map((item, idx) => {
              const st = STATUS_META[item.status] || STATUS_META.CANNOT_VERIFY;
              const changeSummary =
                item.status === 'CANNOT_VERIFY'
                  ? 'Permission check failed closed · linked context unavailable under your permissions'
                  : item.changes?.length > 0
                  ? item.changes
                      .map((c) =>
                        c.detail
                          ? `${c.sourceKey || 'Spec'} (${c.detail})`
                          : `${c.sourceKey || item.issueKey} ${c.field} changed`
                      )
                      .join(' · ')
                  : 'All scoped Jira & Confluence checks match';

              return (
                <div className="cp-v7-item" key={`${item.issueKey || 'redacted'}-${item.slot}-${idx}`}>
                  <div className="cp-v7-item-left">
                    <span className={`${st.dot} cp-v7-item-dot`} />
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
                          <span>Restricted issue</span>
                        )}
                        <span>{item.summary}</span>
                        <span className="cp-key-pill">{item.slot}</span>
                      </div>
                      <div className="cp-v7-item-sub">
                        {changeSummary}
                        {item.structuralSectionChanges?.length > 0
                          ? ` · Section: ${item.structuralSectionChanges.join(', ')}`
                          : ''}
                      </div>
                    </div>
                  </div>
                  <div className="cp-v7-item-right">
                    <span className={st.cls}>{st.label}</span>
                    {item.receiptId && <span className="cp-hash">{item.receiptId}</span>}
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}

      <div className="cp-v7-meta-line">
        <span>Zero confidential prose stored · Checked live under your Jira &amp; Confluence permissions</span>
      </div>
    </div>
  );
}
