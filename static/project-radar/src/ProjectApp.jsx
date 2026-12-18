// Human-First Linear-Style Project Context Drift Radar (Strict 4/8px Grid · Zero Inline Styles)
import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';

const STATUS_META = {
  UNCHANGED: { label: 'Up to date', cls: 'cp-lozenge cp-lozenge-same', dot: 'cp-dot cp-dot-same' },
  REVIEW_REQUIRED: { label: 'Needs review', cls: 'cp-lozenge cp-lozenge-changed', dot: 'cp-dot cp-dot-changed' },
  CANNOT_VERIFY: { label: 'Restricted', cls: 'cp-lozenge cp-lozenge-unknown', dot: 'cp-dot cp-dot-unknown' },
  NO_CHECKPOINT: { label: 'Unlocked', cls: 'cp-lozenge cp-lozenge-none', dot: 'cp-dot cp-dot-none' },
};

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

function isTeamSlotName(slot) {
  const s = String(slot || 'default').toLowerCase();
  return s !== 'default' && !s.startsWith('personal');
}

function describeCannotVerifyItem(reasonCodes = []) {
  const codes = Array.isArray(reasonCodes) ? reasonCodes : [];
  if (codes.includes('EXPIRED_BASELINE')) {
    return {
      badge: 'Expired',
      summary: 'Baseline exceeded 30-day TTL · re-capture checkpoint to verify',
    };
  }
  if (
    codes.includes('FIELD_SIZE_EXCEEDED') ||
    codes.includes('DEPENDENCY_LIMIT_EXCEEDED') ||
    codes.includes('SUBTASK_LIMIT_EXCEEDED') ||
    codes.includes('CONFLUENCE_LIMIT_EXCEEDED')
  ) {
    return {
      badge: 'Over limit',
      summary: 'Work-item or linked-graph size exceeded deterministic bounds · failed closed',
    };
  }
  if (codes.includes('TRANSIENT_API_ERROR')) {
    return {
      badge: 'API retry',
      summary: 'Temporary Jira or Confluence API timeout/rate-limit · refresh to retry',
    };
  }
  if (codes.includes('CONCURRENT_MODIFICATION')) {
    return {
      badge: 'Concurrent edit',
      summary: 'Work item mutated mid-verification · refresh to re-verify cleanly',
    };
  }
  if (codes.includes('INVALID_BASELINE')) {
    return {
      badge: 'Invalid baseline',
      summary: 'Stored baseline integrity check failed · replace checkpoint',
    };
  }
  return {
    badge: 'Restricted',
    summary: 'Permission check failed closed · linked context unavailable under your permissions',
  };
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

function FreshnessDonut({ percent = null, hasDrift = false, hasUnknown = false }) {
  const isEmpty = percent === null || percent === undefined;
  const safePct = isEmpty ? 0 : Math.max(0, Math.min(100, Number(percent) || 0));
  const r = 20;
  const circ = 2 * Math.PI * r;
  const dash = isEmpty ? 0 : (safePct / 100) * circ;
  const arcClass = isEmpty
    ? 'cp-ring-arc-none'
    : safePct === 100
    ? 'cp-ring-arc-same'
    : hasUnknown && !hasDrift && safePct === 0
    ? 'cp-ring-arc-unknown'
    : hasDrift
    ? 'cp-ring-arc-changed'
    : 'cp-ring-arc-same';

  return (
    <svg
      className="cp-ring-svg"
      viewBox="0 0 56 56"
      role="img"
      aria-label={isEmpty ? 'No tracked baselines yet' : `Freshness ${safePct}%`}
    >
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
        {isEmpty ? '—' : `${safePct}%`}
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
  const [pendingReplaceKey, setPendingReplaceKey] = useState(null);
  const [errorMsg, setErrorMsg] = useState(null);
  const [copiedMsg, setCopiedMsg] = useState(null);
  const [showMarkdown, setShowMarkdown] = useState(false);
  const inFlight = useRef(false);
  const lastSyncRef = useRef(0);
  const toastTimerRef = useRef(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);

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

  const executeQuickLock = async (cleaned, confirmReplace = false) => {
    if (!VALID_JIRA_KEY.test(cleaned) || inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    setErrorMsg(null);
    try {
      const res = await bridge.invoke('captureIssueFromRadar', {
        issueKey: cleaned,
        slot: 'coding-agent',
        confirmReplace,
      });
      if (res?.ok) {
        setQuickKey('');
        setPendingReplaceKey(null);
        if (res.summary) {
          setData(res);
          inFlight.current = false;
          setBusy(false);
        } else {
          inFlight.current = false;
          await runSweep();
        }
      } else if (res?.errorCode === 'CONFIRM_REPLACE_REQUIRED' && !confirmReplace) {
        setPendingReplaceKey(cleaned);
        inFlight.current = false;
        setBusy(false);
      } else {
        setPendingReplaceKey(null);
        setErrorMsg(
          res?.message ||
            `Could not lock ${cleaned} under your current Jira/Confluence permissions.`
        );
        inFlight.current = false;
        setBusy(false);
      }
    } catch {
      setErrorMsg(`Could not lock ${cleaned}.`);
      inFlight.current = false;
      setBusy(false);
    }
  };

  const handleQuickCapture = async (e) => {
    e.preventDefault();
    const cleaned = quickKey.trim().toUpperCase();
    await executeQuickLock(cleaned, false);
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
        slot: 'coding-agent',
      });
      if (res?.ok) {
        const lockedCount = res.batchCapturedCount ?? res.capturedCount ?? 0;
        setCopiedMsg(
          `Locked ${lockedCount} active issue${lockedCount === 1 ? '' : 's'} in team slot "coding-agent".`
        );
        if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        toastTimerRef.current = setTimeout(() => setCopiedMsg(null), 3000);
        if (res.summary) {
          setData(res);
          inFlight.current = false;
          setBusy(false);
        } else {
          inFlight.current = false;
          await runSweep();
        }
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
      bridge.router
        .open({ target: 'issue', issueKey: key })
        .catch(() => bridge.router.open(`/browse/${encodeURIComponent(key)}`).catch(() => {}));
    }
  };

  const handleCopyReport = async () => {
    if (!data?.markdownReport) return;
    const ok = await copyTextSafe(data.markdownReport);
    if (ok) {
      setCopiedMsg('Copied sprint readiness report to clipboard.');
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      toastTimerRef.current = setTimeout(() => setCopiedMsg(null), 2500);
    } else {
      setShowMarkdown(true);
    }
  };

  const summary = data?.summary;
  const allItems = data?.items || [];
  const hasNonPermUnknown = allItems.some(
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
  const unknownCategoryLabel = hasNonPermUnknown ? 'Cannot verify' : 'Restricted';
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
          {summary?.sweptAt && (
            <span className="cp-v7-meta-line">Swept {formatRelativeUtc(summary.sweptAt)}</span>
          )}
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

      {pendingReplaceKey && (
        <div className="cp-confirm-box" role="region" aria-label="Confirm baseline replacement">
          <p className="cp-confirm-text">
            {pendingReplaceKey} already has an active team baseline in &ldquo;coding-agent&rdquo;. Replace it with the current Jira and Confluence state?
          </p>
          <div className="cp-actions">
            <button
              type="button"
              className="cp-btn cp-btn-primary"
              disabled={busy}
              onClick={() => executeQuickLock(pendingReplaceKey, true)}
            >
              Confirm replace
            </button>
            <button
              type="button"
              className="cp-btn"
              disabled={busy}
              onClick={() => setPendingReplaceKey(null)}
            >
              Cancel
            </button>
          </div>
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
                <span className="cp-dot cp-dot-unknown" /> {unknownCategoryLabel}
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
              ['CANNOT_VERIFY', `${unknownCategoryLabel} (${summary?.cannotVerifyCount ?? 0})`],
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
              const unknownMeta =
                item.status === 'CANNOT_VERIFY'
                  ? describeCannotVerifyItem(item.reasonCodes)
                  : null;
              const changeSummary =
                item.status === 'CANNOT_VERIFY'
                  ? unknownMeta.summary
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
                        <span className="cp-key-pill">
                          {isTeamSlotName(item.slot) ? `Team · ${item.slot}` : `Personal · ${item.slot}`}
                        </span>
                      </div>
                      <div className="cp-v7-item-sub">
                        {changeSummary}
                        {item.structuralSectionChanges?.length > 0
                          ? ` · Section: ${item.structuralSectionChanges.join(', ')}`
                          : ''}
                        {item.capturedAt ? ` · Locked ${formatRelativeUtc(item.capturedAt)}` : ''}
                      </div>
                    </div>
                  </div>
                  <div className="cp-v7-item-right">
                    <span className={st.cls}>{unknownMeta ? unknownMeta.badge : st.label}</span>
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
