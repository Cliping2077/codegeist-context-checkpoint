import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';

const STATUS_META = {
  NO_CHECKPOINT: {
    label: 'No checkpoint',
    bannerClass: 'cp-banner cp-banner-none',
    lozengeClass: 'cp-lozenge cp-lozenge-none',
    svgNodeClass: 'cp-svg-node-none',
  },
  UNCHANGED: {
    label: 'Unchanged',
    bannerClass: 'cp-banner cp-banner-same',
    lozengeClass: 'cp-lozenge cp-lozenge-same',
    svgNodeClass: 'cp-svg-node-same',
  },
  REVIEW_REQUIRED: {
    label: 'Review required',
    bannerClass: 'cp-banner cp-banner-changed',
    lozengeClass: 'cp-lozenge cp-lozenge-changed',
    svgNodeClass: 'cp-svg-node-changed',
  },
  CANNOT_VERIFY: {
    label: 'Cannot verify',
    bannerClass: 'cp-banner cp-banner-unknown',
    lozengeClass: 'cp-lozenge cp-lozenge-unknown',
    svgNodeClass: 'cp-svg-node-unknown',
  },
};

const PRESET_SLOTS = ['default', 'coding-agent', 'pre-pr', 'qa-handoff'];
const VALID_JIRA_KEY = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/i;

function formatTimestamp(iso) {
  if (!iso || typeof iso !== 'string') return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function truncateText(str, max = 22) {
  if (!str) return '';
  return str.length > max ? `${str.slice(0, max - 1)}…` : str;
}

async function copyTextSafe(text) {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to iframe-compatible execCommand fallback
    }
  }
  if (typeof document !== 'undefined') {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'readonly');
    ta.className = 'cp-sr-copy';
    document.body.appendChild(ta);
    ta.select();
    let copied = false;
    try {
      copied = document.execCommand('copy');
    } catch {
      copied = false;
    }
    document.body.removeChild(ta);
    return copied;
  }
  return false;
}

function ConnectedTopologySvg({ report, issueKey }) {
  const anchor = report?.liveView?.anchor;
  const parent = report?.liveView?.parent || null;
  const subtasks = report?.liveView?.subtasks || [];
  const deps = report?.liveView?.dependencies || [];
  const confPages = report?.liveView?.confluencePages || [];
  if (!anchor) return null;

  const inbound = deps.filter((d) => d.direction.includes('is blocked by')).slice(0, 5);
  const outbound = deps.filter((d) => !d.direction.includes('is blocked by')).slice(0, 5);
  const topNodes = [
    ...(parent
      ? [
          {
            kind: 'parent',
            id: `parent-${parent.id}`,
            title: `Parent: ${parent.key || `#${parent.id}`}`,
            sub: `${parent.statusName} · ${truncateText(parent.summary, 14)}`,
            drifted:
              anchor.parentLinkChanged ||
              parent.isNewSinceCheckpoint ||
              parent.changedFields?.length > 0,
          },
        ]
      : []),
    ...confPages.slice(0, 3).map((pg) => ({
      kind: 'conf',
      id: `conf-${pg.id}`,
      title: truncateText(`Spec: ${pg.title}`, 21),
      sub:
        pg.capturedVersionNumber && pg.capturedVersionNumber !== pg.versionNumber
          ? `Confluence v${pg.capturedVersionNumber} → v${pg.versionNumber}`
          : `Confluence v${pg.versionNumber} (${pg.adfSectionCount || 0} sec)`,
      drifted: pg.isNewSinceCheckpoint || pg.changedBadges?.length > 0,
    })),
  ];
  const bottomSubs = subtasks.slice(0, 3);

  const anchorStatusMeta = STATUS_META[report.status] || STATUS_META.CANNOT_VERIFY;
  const anchorDrifted = anchor.summaryChanged || anchor.descriptionChanged;
  const anchorNodeClass =
    report.status === 'CANNOT_VERIFY'
      ? 'cp-svg-node-unknown'
      : anchorDrifted
      ? 'cp-svg-node-changed'
      : anchorStatusMeta.svgNodeClass;

  const centerX = 245;
  const centerY = 132;
  const boxW = 150;
  const boxH = 50;

  return (
    <div className="cp-topology-wrap">
      <svg
        className="cp-topology-svg"
        viewBox="0 0 640 310"
        role="img"
        aria-label="Connected Jira hierarchy, blockers, and Confluence specification topology"
      >
        {/* Top Tier: Parent Epic/Story + Linked Confluence Specs */}
        {topNodes.map((tn, idx) => {
          const spacing = 156;
          const startX = 320 - ((topNodes.length - 1) * spacing) / 2 - 73;
          const x = startX + idx * spacing;
          const y = 14;
          return (
            <g key={tn.id}>
              <line
                x1={x + 73}
                y1={y + 42}
                x2={centerX + boxW / 2}
                y2={centerY}
                className={tn.drifted ? 'cp-svg-edge-changed' : 'cp-svg-edge'}
              />
              <rect
                x={x}
                y={y}
                width="146"
                height="42"
                rx="4"
                className={tn.drifted ? 'cp-svg-node-changed' : 'cp-svg-node-info'}
              />
              <text x={x + 8} y={y + 16} className="cp-svg-title">
                {tn.title}
              </text>
              <text x={x + 8} y={y + 31} className="cp-svg-sub">
                {tn.sub}
              </text>
            </g>
          );
        })}

        {/* Left Tier: Upstream Blockers */}
        {inbound.map((dep, idx) => {
          const stepY = Math.min(44, 175 / Math.max(1, inbound.length));
          const startY = centerY + 25 - ((inbound.length - 1) * stepY) / 2 - 19;
          const x = 14;
          const y = startY + idx * stepY;
          const drifted = dep.isNewSinceCheckpoint || dep.changedFields?.length > 0;
          return (
            <g key={`in-${dep.id}`}>
              <line
                x1={x + 150}
                y1={y + 19}
                x2={centerX}
                y2={centerY + boxH / 2}
                className={drifted ? 'cp-svg-edge-changed' : 'cp-svg-edge'}
              />
              <rect
                x={x}
                y={y}
                width="150"
                height="38"
                rx="4"
                className={
                  drifted
                    ? 'cp-svg-node-changed'
                    : report.status === 'NO_CHECKPOINT'
                    ? 'cp-svg-node-none'
                    : 'cp-svg-node-same'
                }
              />
              <text x={x + 8} y={y + 15} className="cp-svg-title">
                {`${dep.key || `#${dep.id}`} · ${truncateText(dep.statusName, 10)}`}
              </text>
              <text x={x + 8} y={y + 29} className="cp-svg-sub">
                {drifted
                  ? `Drift: ${dep.isNewSinceCheckpoint ? 'new link' : dep.changedFields.join(',')}`
                  : truncateText(dep.summary, 22)}
              </text>
            </g>
          );
        })}

        {/* Center Anchor Node */}
        <g>
          <rect
            x={centerX}
            y={centerY}
            width={boxW}
            height={boxH}
            rx="5"
            className={anchorNodeClass}
          />
          <text x={centerX + 10} y={centerY + 20} className="cp-svg-title">
            {`${issueKey || anchor.key || `#${anchor.id}`} (Anchor)`}
          </text>
          <text x={centerX + 10} y={centerY + 36} className="cp-svg-sub">
            {`${STATUS_META[report.status]?.label || report.status} · ${anchor.adfSections?.length ?? 0} ADF sec`}
          </text>
        </g>

        {/* Bottom Tier: Direct Subtasks */}
        {bottomSubs.map((st, idx) => {
          const spacing = 160;
          const startX = 320 - ((bottomSubs.length - 1) * spacing) / 2 - 73;
          const x = startX + idx * spacing;
          const y = 236;
          const drifted = st.isNewSinceCheckpoint || st.changedFields?.length > 0;
          return (
            <g key={`sub-${st.id}`}>
              <line
                x1={centerX + boxW / 2}
                y1={centerY + boxH}
                x2={x + 73}
                y2={y}
                className={drifted ? 'cp-svg-edge-changed' : 'cp-svg-edge'}
              />
              <rect
                x={x}
                y={y}
                width="146"
                height="38"
                rx="4"
                className={
                  drifted
                    ? 'cp-svg-node-changed'
                    : report.status === 'NO_CHECKPOINT'
                    ? 'cp-svg-node-none'
                    : 'cp-svg-node-same'
                }
              />
              <text x={x + 8} y={y + 15} className="cp-svg-title">
                {`Sub: ${st.key || `#${st.id}`} · ${truncateText(st.statusName, 8)}`}
              </text>
              <text x={x + 8} y={y + 29} className="cp-svg-sub">
                {drifted
                  ? `Drift: ${st.isNewSinceCheckpoint ? 'new subtask' : st.changedFields.join(',')}`
                  : truncateText(st.summary, 20)}
              </text>
            </g>
          );
        })}

        {/* Right Tier: Downstream Blocked Items */}
        {outbound.map((dep, idx) => {
          const stepY = Math.min(44, 175 / Math.max(1, outbound.length));
          const startY = centerY + 25 - ((outbound.length - 1) * stepY) / 2 - 19;
          const x = 476;
          const y = startY + idx * stepY;
          const drifted = dep.isNewSinceCheckpoint || dep.changedFields?.length > 0;
          return (
            <g key={`out-${dep.id}`}>
              <line
                x1={centerX + boxW}
                y1={centerY + boxH / 2}
                x2={x}
                y2={y + 19}
                className={drifted ? 'cp-svg-edge-changed' : 'cp-svg-edge'}
              />
              <rect
                x={x}
                y={y}
                width="150"
                height="38"
                rx="4"
                className={
                  drifted
                    ? 'cp-svg-node-changed'
                    : report.status === 'NO_CHECKPOINT'
                    ? 'cp-svg-node-none'
                    : 'cp-svg-node-same'
                }
              />
              <text x={x + 8} y={y + 15} className="cp-svg-title">
                {`${dep.key || `#${dep.id}`} · ${truncateText(dep.statusName, 10)}`}
              </text>
              <text x={x + 8} y={y + 29} className="cp-svg-sub">
                {drifted
                  ? `Drift: ${dep.isNewSinceCheckpoint ? 'new link' : dep.changedFields.join(',')}`
                  : truncateText(dep.summary, 22)}
              </text>
            </g>
          );
        })}

        <text x="14" y="298" className="cp-svg-sub">
          Top: Parent &amp; Confluence Specs · Left: Blockers (is blocked by) · Center/Bottom: Issue &amp; Subtasks · Right: Downstream (blocks)
        </text>
      </svg>
    </div>
  );
}

export default function App({
  bridge = { invoke, view, router },
  initialReport = null,
  initialIssueKey = null,
}) {
  const [selectedSlot, setSelectedSlot] = useState(initialReport?.slot || 'default');
  const [activeTab, setActiveTab] = useState('scope');
  const [report, setReport] = useState(initialReport);
  const [issueKey, setIssueKey] = useState(initialIssueKey);
  const [busyAction, setBusyAction] = useState(initialReport ? null : 'loading');
  const [errorMsg, setErrorMsg] = useState(null);
  const [confirmMode, setConfirmMode] = useState(null);
  const [showDescriptions, setShowDescriptions] = useState(Boolean(initialReport));
  const [copiedBanner, setCopiedBanner] = useState(null);
  const inFlightRef = useRef(false);

  useEffect(() => {
    if (bridge.view?.theme?.enable) {
      bridge.view.theme.enable().catch(() => {});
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
    (actionLabel = 'recheck', targetSlot = selectedSlot, recordAudit = false) =>
      runExclusive(actionLabel, async () => {
        const resolverMethod = recordAudit ? 'recheck' : 'getStatus';
        const res = await bridge.invoke(resolverMethod, { slot: targetSlot });
        if (res?.issueKey) setIssueKey(res.issueKey);
        if (res?.report) {
          setReport(res.report);
        } else {
          setErrorMsg('Received an unexpected response from resolver.');
        }
      }),
    [bridge, runExclusive, selectedSlot]
  );

  useEffect(() => {
    if (!initialReport) {
      loadStatus('loading', selectedSlot, false);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const handleSelectSlot = (nextSlot) => {
    if (busyAction !== null || nextSlot === selectedSlot) return;
    setSelectedSlot(nextSlot);
    setConfirmMode(null);
    loadStatus('loading', nextSlot, false);
  };

  const handleCaptureNew = () =>
    runExclusive('capture', async () => {
      const res = await bridge.invoke('captureCheckpoint', {
        slot: selectedSlot,
        confirmReplace: false,
      });
      if (res?.issueKey) setIssueKey(res.issueKey);
      if (res?.ok && res.report) {
        setReport(res.report);
        setConfirmMode(null);
      } else if (res?.errorCode === 'CONFIRM_REPLACE_REQUIRED') {
        setConfirmMode('replace');
      } else {
        if (res?.report) setReport(res.report);
        setErrorMsg(
          res?.message ||
            'Could not capture a complete checkpoint under your current Jira/Confluence permissions.'
        );
      }
    });

  const handleConfirmReplace = () =>
    runExclusive('replace', async () => {
      const res = await bridge.invoke('captureCheckpoint', {
        slot: selectedSlot,
        confirmReplace: true,
      });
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
      const res = await bridge.invoke('deleteCheckpoint', { slot: selectedSlot });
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

  const handleOpenConfluence = (webuiPath) => {
    if (typeof webuiPath !== 'string' || !webuiPath.startsWith('/')) return;
    const pathWithWiki = webuiPath.startsWith('/wiki/') ? webuiPath : `/wiki${webuiPath}`;
    if (bridge.router?.open) {
      bridge.router.open(pathWithWiki).catch(() => {});
    }
  };

  const handleCopyText = async (label, text) => {
    const ok = await copyTextSafe(text);
    setCopiedBanner(
      ok
        ? `Copied ${label} to clipboard.`
        : `Clipboard restricted by browser — select and copy from the ${label} box below.`
    );
    setTimeout(() => setCopiedBanner(null), 3000);
  };

  const activeStatus = report?.status || 'CANNOT_VERIFY';
  const meta = STATUS_META[activeStatus] || STATUS_META.CANNOT_VERIFY;
  const hasBaseline =
    Boolean(report?.checkpointAt) ||
    (report &&
      report.status !== 'NO_CHECKPOINT' &&
      !report.reasonCodes?.includes('ANCHOR_UNAVAILABLE') &&
      !report.reasonCodes?.includes('UNTRUSTED_CONTEXT'));
  const isBusy = busyAction !== null;
  const liveAnchor = report?.liveView?.anchor || null;
  const liveParent = report?.liveView?.parent || null;
  const liveSubtasks = report?.liveView?.subtasks || [];
  const liveDeps = report?.liveView?.dependencies || [];
  const liveConf = report?.liveView?.confluencePages || [];
  const capturedSlotSet = new Set((report?.availableSlots || []).map((s) => s.slot));
  const allSlotNames = Array.from(new Set([...PRESET_SLOTS, ...capturedSlotSet]));
  const totalGraphNodes =
    1 + (liveParent ? 1 : 0) + liveSubtasks.length + liveDeps.length + liveConf.length;

  return (
    <div className="cp-shell" aria-busy={isBusy}>
      <header className="cp-topbar">
        <div className="cp-title-group">
          <h1 className="cp-title">Context Checkpoint</h1>
          {(issueKey || report?.scope?.anchorKey) && (
            <span className="cp-key-pill">{issueKey || report.scope.anchorKey}</span>
          )}
          {report?.merkle?.receiptId && report.status !== 'NO_CHECKPOINT' && (
            <span className="cp-receipt-pill">{report.merkle.receiptId}</span>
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
              onClick={() => loadStatus('recheck', selectedSlot, true)}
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

      <div className="cp-slotbar" role="navigation" aria-label="Baseline slots">
        <span className="cp-row-meta">Baseline Slot:</span>
        <div className="cp-slot-pills">
          {allSlotNames.map((slotName) => {
            const active = slotName === selectedSlot;
            const exists = capturedSlotSet.has(slotName);
            return (
              <button
                key={slotName}
                type="button"
                disabled={isBusy}
                className={active ? 'cp-slot-btn cp-slot-btn-active' : 'cp-slot-btn'}
                onClick={() => handleSelectSlot(slotName)}
              >
                {exists ? `● ${slotName}` : slotName}
              </button>
            );
          })}
        </div>
      </div>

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
              onClick={() => loadStatus('recheck', selectedSlot, false)}
            >
              Retry
            </button>
          </div>
        </div>
      )}

      {copiedBanner && (
        <div className="cp-banner cp-banner-same" role="status">
          <p className="cp-banner-text">{copiedBanner}</p>
        </div>
      )}

      {confirmMode === 'replace' && (
        <div className="cp-confirm-box" role="region" aria-label="Confirm checkpoint replacement">
          <p className="cp-confirm-text">
            Replace slot &ldquo;{selectedSlot}&rdquo; with current readable Jira fields, ADF sections, parent/subtasks, blocking dependencies, and linked Confluence specs?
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
            Delete your personal checkpoint in slot &ldquo;{selectedSlot}&rdquo; for this work item?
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
              <div className="cp-tag-list">
                <span
                  className={
                    report.status === 'UNCHANGED'
                      ? 'cp-lozenge cp-lozenge-same'
                      : report.status === 'REVIEW_REQUIRED'
                      ? 'cp-lozenge cp-lozenge-changed'
                      : report.status === 'CANNOT_VERIFY'
                      ? 'cp-lozenge cp-lozenge-unknown'
                      : 'cp-lozenge cp-lozenge-none'
                  }
                >
                  Jira Workflow Gate: {report.status === 'UNCHANGED' ? 'Pass' : 'Blocked'}
                </span>
                <span
                  className={
                    report.status === 'UNCHANGED'
                      ? 'cp-lozenge cp-lozenge-same'
                      : 'cp-lozenge cp-lozenge-none'
                  }
                >
                  CI Merkle Gate: {report.status === 'UNCHANGED' ? 'Verified' : 'Hold'}
                </span>
                <span className="cp-lozenge cp-lozenge-info">
                  Rovo Skill + MCP v2: Active
                </span>
              </div>
            </section>

            {report.unavailableNotice && (
              <div className="cp-unavailable-box" role="alert">
                {report.unavailableNotice}
              </div>
            )}

            <nav className="cp-tabs" aria-label="Context Checkpoint views">
              <button
                type="button"
                className={activeTab === 'scope' ? 'cp-tab cp-tab-active' : 'cp-tab'}
                onClick={() => setActiveTab('scope')}
              >
                Scope &amp; Structural Diff
              </button>
              <button
                type="button"
                className={activeTab === 'topology' ? 'cp-tab cp-tab-active' : 'cp-tab'}
                onClick={() => setActiveTab('topology')}
              >
                Topology Graph ({totalGraphNodes})
              </button>
              <button
                type="button"
                className={activeTab === 'handoff' ? 'cp-tab cp-tab-active' : 'cp-tab'}
                onClick={() => setActiveTab('handoff')}
              >
                Agent Handoff &amp; CI Receipt
              </button>
              <button
                type="button"
                className={activeTab === 'audit' ? 'cp-tab cp-tab-active' : 'cp-tab'}
                onClick={() => setActiveTab('audit')}
              >
                Audit Ledger ({report.auditLog?.length || 0})
              </button>
            </nav>

            {activeTab === 'scope' && liveAnchor && (
              <section className="cp-section" aria-label="Monitored context scope">
                <div className="cp-section-header">
                  <span>Connected Work Graph (Slot: {selectedSlot})</span>
                  <button
                    type="button"
                    className="cp-btn-link"
                    onClick={() => setShowDescriptions((v) => !v)}
                  >
                    {showDescriptions ? 'Hide live previews' : 'Show live previews'}
                  </button>
                </div>

                {/* Task Summary */}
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

                {/* Task Description + Structural ADF Pinpointing */}
                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">
                      Task description ({liveAnchor.adfSections?.length ?? 0} ADF sections)
                    </span>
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

                  {report.structuralDiff &&
                    (report.structuralDiff.facetChanges?.length > 0 ||
                      report.structuralDiff.sectionDiffs?.length > 0) && (
                      <ul className="cp-diff-list">
                        {report.structuralDiff.facetChanges?.map((fc) => (
                          <li key={fc.facet}>{fc.label}</li>
                        ))}
                        {report.structuralDiff.sectionDiffs?.map((sd, idx) => (
                          <li key={`sd-${idx}`}>
                            {sd.changeType === 'sections_removed'
                              ? `${sd.removedCount} previous section(s) removed`
                              : sd.changeType === 'section_added'
                              ? `New section added: "${sd.liveHeading}"`
                              : `Section "${sd.liveHeading}" modified (${sd.capturedBodyShort} → ${sd.currentBodyShort})`}
                          </li>
                        ))}
                      </ul>
                    )}

                  {showDescriptions && (
                    <pre className="cp-preview">{liveAnchor.descriptionPreview}</pre>
                  )}
                </div>

                {/* Parent Epic / Story (if present) */}
                {liveParent && (
                  <div className="cp-row">
                    <div className="cp-row-top">
                      <span className="cp-row-label">
                        <span>Parent Epic / Story:</span>
                        {liveParent.key ? (
                          <button
                            type="button"
                            className="cp-btn-link"
                            onClick={() => handleOpenIssue(liveParent.key)}
                          >
                            {liveParent.key}
                          </button>
                        ) : (
                          <span>#{liveParent.id}</span>
                        )}
                        <span className="cp-lozenge cp-lozenge-none">{liveParent.statusName}</span>
                      </span>
                      <div className="cp-tag-list">
                        {(liveAnchor.parentLinkChanged || liveParent.isNewSinceCheckpoint) && (
                          <span className="cp-lozenge cp-lozenge-changed">Parent re-linked</span>
                        )}
                        {liveParent.changedFields?.map((f) => (
                          <span className="cp-lozenge cp-lozenge-changed" key={f}>
                            {f} changed
                          </span>
                        ))}
                        {!liveAnchor.parentLinkChanged &&
                          !liveParent.isNewSinceCheckpoint &&
                          (!liveParent.changedFields || liveParent.changedFields.length === 0) &&
                          report.status !== 'NO_CHECKPOINT' && (
                            <span className="cp-lozenge cp-lozenge-same">Matched</span>
                          )}
                      </div>
                    </div>
                    <div className="cp-row-meta">{liveParent.summary}</div>
                  </div>
                )}

                {/* Direct Subtasks (if present) */}
                {liveSubtasks.length > 0 && (
                  <>
                    <div className="cp-row">
                      <div className="cp-row-top">
                        <span className="cp-row-label">
                          Direct subtasks ({liveSubtasks.length}/{report.scope?.maxSubtasks ?? 10})
                        </span>
                        <span
                          className={
                            liveAnchor.subtaskSetChanged
                              ? 'cp-lozenge cp-lozenge-changed'
                              : report.status === 'NO_CHECKPOINT'
                              ? 'cp-lozenge cp-lozenge-none'
                              : 'cp-lozenge cp-lozenge-same'
                          }
                        >
                          {liveAnchor.subtaskSetChanged
                            ? 'Set changed'
                            : report.status === 'NO_CHECKPOINT'
                            ? 'Live'
                            : 'Tracked'}
                        </span>
                      </div>
                    </div>
                    {liveSubtasks.map((st) => {
                      const subDrifted = st.isNewSinceCheckpoint || st.changedFields?.length > 0;
                      return (
                        <div className="cp-row" key={`sub-row-${st.id}`}>
                          <div className="cp-row-top">
                            <span className="cp-row-label">
                              {st.key ? (
                                <button
                                  type="button"
                                  className="cp-btn-link"
                                  onClick={() => handleOpenIssue(st.key)}
                                >
                                  {st.key}
                                </button>
                              ) : (
                                <span>Subtask #{st.id}</span>
                              )}
                              <span className="cp-lozenge cp-lozenge-none">{st.statusName}</span>
                            </span>
                            <div className="cp-tag-list">
                              {st.isNewSinceCheckpoint && (
                                <span className="cp-lozenge cp-lozenge-changed">New subtask</span>
                              )}
                              {st.changedFields?.map((f) => (
                                <span className="cp-lozenge cp-lozenge-changed" key={f}>
                                  {f} changed
                                </span>
                              ))}
                              {!subDrifted && report.status !== 'NO_CHECKPOINT' && (
                                <span className="cp-lozenge cp-lozenge-same">Matched</span>
                              )}
                            </div>
                          </div>
                          <div className="cp-row-meta">{st.summary}</div>
                        </div>
                      );
                    })}
                  </>
                )}

                {/* Linked Confluence Specification Pages + AST Section Diffs */}
                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">
                      Linked Confluence specs ({liveConf.length}/{report.scope?.maxConfluencePages ?? 10})
                    </span>
                    <span
                      className={
                        liveAnchor.confluenceSetChanged
                          ? 'cp-lozenge cp-lozenge-changed'
                          : liveConf.length === 0
                          ? 'cp-lozenge cp-lozenge-none'
                          : report.status === 'NO_CHECKPOINT'
                          ? 'cp-lozenge cp-lozenge-info'
                          : 'cp-lozenge cp-lozenge-same'
                      }
                    >
                      {liveAnchor.confluenceSetChanged
                        ? 'Set changed'
                        : liveConf.length === 0
                        ? 'None linked'
                        : report.status === 'NO_CHECKPOINT'
                        ? 'Discovered'
                        : 'Tracked'}
                    </span>
                  </div>
                  <div className="cp-row-meta">
                    Auto-discovers Confluence pages via remote links and ADF Smart Links (tracks version + AST sections).
                  </div>
                </div>

                {liveConf.map((pg) => {
                  const hasConfDrift = pg.isNewSinceCheckpoint || pg.changedBadges?.length > 0;
                  return (
                    <div className="cp-row" key={`conf-row-${pg.id}`}>
                      <div className="cp-row-top">
                        <span className="cp-row-label">
                          {pg.webui ? (
                            <button
                              type="button"
                              className="cp-btn-link"
                              onClick={() => handleOpenConfluence(pg.webui)}
                            >
                              Confluence #{pg.id}
                            </button>
                          ) : (
                            <span className="cp-key-pill">Confluence #{pg.id}</span>
                          )}
                          <span className="cp-lozenge cp-lozenge-info">
                            v{pg.versionNumber}
                            {pg.adfSectionCount > 0 ? ` · ${pg.adfSectionCount} ADF sec` : ''}
                          </span>
                        </span>
                        <div className="cp-tag-list">
                          {pg.isNewSinceCheckpoint && (
                            <span className="cp-lozenge cp-lozenge-changed">New spec link</span>
                          )}
                          {pg.changedBadges?.map((b) => (
                            <span className="cp-lozenge cp-lozenge-changed" key={b}>
                              {b}
                            </span>
                          ))}
                          {!hasConfDrift && report.status !== 'NO_CHECKPOINT' && (
                            <span className="cp-lozenge cp-lozenge-same">Version matched</span>
                          )}
                        </div>
                      </div>
                      <div className="cp-row-meta">{pg.title}</div>
                      {pg.structuralDiff &&
                        (pg.structuralDiff.facetChanges?.length > 0 ||
                          pg.structuralDiff.sectionDiffs?.length > 0) && (
                          <ul className="cp-diff-list">
                            {pg.structuralDiff.facetChanges?.map((fc) => (
                              <li key={fc.facet}>Confluence {fc.label}</li>
                            ))}
                            {pg.structuralDiff.sectionDiffs?.map((sd, idx) => (
                              <li key={`csd-${idx}`}>
                                {sd.changeType === 'sections_removed'
                                  ? `Confluence: ${sd.removedCount} section(s) removed`
                                  : sd.changeType === 'section_added'
                                  ? `Confluence section added: "${sd.liveHeading}"`
                                  : `Confluence section "${sd.liveHeading}" modified`}
                              </li>
                            ))}
                          </ul>
                        )}
                    </div>
                  );
                })}

                {/* Direct Blocking Jira Set */}
                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">
                      Direct blocking Jira set ({liveDeps.length}/{report.scope?.maxDependencies ?? 10})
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

            {activeTab === 'topology' && (
              <section className="cp-section" aria-label="Connected context topology">
                <div className="cp-section-header">
                  <span>Connected Work &amp; Spec Readiness Topology</span>
                  <span className="cp-hash">5-Tier Deterministic Graph</span>
                </div>
                {liveAnchor ? (
                  <ConnectedTopologySvg
                    report={report}
                    issueKey={issueKey || report.scope?.anchorKey}
                  />
                ) : (
                  <div className="cp-row">
                    <span className="cp-row-meta">
                      Live topology cannot be rendered when anchor context is unavailable.
                    </span>
                  </div>
                )}
              </section>
            )}

            {activeTab === 'handoff' && (
              <section className="cp-section" aria-label="Agent handoff and PR verification receipt">
                <div className="cp-section-header">
                  <span>Merkle SHA-256 CI Receipt &amp; Coding Agent Handoff</span>
                  {report.merkle?.receiptId && (
                    <span className="cp-hash">{report.merkle.receiptId}</span>
                  )}
                </div>

                {report.merkle && (
                  <div className="cp-row">
                    <div className="cp-hash">
                      Baseline Merkle Root: {report.merkle.baselineRoot || '(No baseline captured yet)'}
                    </div>
                    <div className="cp-hash">
                      Live Verified Root: {report.merkle.currentRoot || '—'} ({report.merkle.leafCount} Merkle leaves)
                    </div>
                  </div>
                )}

                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">1. Coding Agent Handoff Contract (MCP Guardrail Prompt)</span>
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      disabled={!report.artifacts?.handoffPrompt}
                      onClick={() =>
                        handleCopyText('Agent Handoff Contract', report.artifacts?.handoffPrompt)
                      }
                    >
                      Copy Agent Handoff Prompt
                    </button>
                  </div>
                  <pre className="cp-preview">
                    {report.artifacts?.handoffPrompt || 'Capture a checkpoint first to generate a bound handoff contract.'}
                  </pre>
                </div>

                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">2. Pull Request &amp; CI Merkle Receipt (`ccp-receipt-v3`)</span>
                    <button
                      type="button"
                      className="cp-btn"
                      disabled={!report.artifacts?.prReceipt}
                      onClick={() =>
                        handleCopyText('PR Verification Receipt', report.artifacts?.prReceipt)
                      }
                    >
                      Copy PR Receipt
                    </button>
                  </div>
                  <pre className="cp-preview">
                    {report.artifacts?.prReceipt || 'Verification receipt unavailable.'}
                  </pre>
                </div>

                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">
                      3. External IDE Agent &amp; Offline CI Gate Quick-Start (`SKILL.md` + MCP v2)
                    </span>
                    <button
                      type="button"
                      className="cp-btn"
                      onClick={() =>
                        handleCopyText(
                          'MCP & CI Quick-Start',
                          `claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp\nnode cli/verify-receipt.mjs --file pr-body.md --issue ${
                            issueKey || report.scope?.anchorKey || 'PROJ-123'
                          } --max-age-minutes 120`
                        )
                      }
                    >
                      Copy CLI Commands
                    </button>
                  </div>
                  <pre className="cp-preview">{`# 1. Connect Claude Code / Cursor / Codex to Atlassian MCP v2 + skills/context-checkpoint/SKILL.md\nclaude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp\n\n# 2. Verify ccp-receipt-v3 Merkle proof offline in Git/CI (zero Jira credentials required)\nnode cli/verify-receipt.mjs --file pr-body.md --issue ${
                    issueKey || report.scope?.anchorKey || 'PROJ-123'
                  } --max-age-minutes 120`}</pre>
                </div>
              </section>
            )}

            {activeTab === 'audit' && (
              <section className="cp-section" aria-label="Verification audit ledger">
                <div className="cp-section-header">
                  <span>Personal Slot Audit Ledger (Slot: {selectedSlot})</span>
                  <span className="cp-hash">Last {report.auditLog?.length || 0} events</span>
                </div>
                {!report.auditLog || report.auditLog.length === 0 ? (
                  <div className="cp-row">
                    <span className="cp-row-meta">
                      No capture or verification events recorded in slot &ldquo;{selectedSlot}&rdquo; yet.
                    </span>
                  </div>
                ) : (
                  report.auditLog.map((ev, idx) => (
                    <div className="cp-row" key={`aud-${idx}-${ev.at}`}>
                      <div className="cp-row-top">
                        <span className="cp-row-label">
                          <span className="cp-key-pill">{ev.source || 'UI'}</span>
                          <span>{ev.event}</span>
                        </span>
                        <span
                          className={
                            STATUS_META[ev.status]?.lozengeClass || 'cp-lozenge cp-lozenge-none'
                          }
                        >
                          {ev.status}
                        </span>
                      </div>
                      <div className="cp-row-meta">
                        {formatTimestamp(ev.at)}
                        {ev.driftCount > 0 ? ` · ${ev.driftCount} drifted field(s)` : ''}
                        {ev.merkleShort ? ` · Merkle ${ev.merkleShort}` : ''}
                      </div>
                    </div>
                  ))
                )}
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
