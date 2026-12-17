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

function IntegrityRing({ status, driftCount = 0 }) {
  const ringMeta =
    status === 'UNCHANGED'
      ? { arcCls: 'cp-ring-arc-same', dash: '132 132', label: '100%' }
      : status === 'REVIEW_REQUIRED'
      ? {
          arcCls: 'cp-ring-arc-changed',
          dash: '86 132',
          label: driftCount > 0 ? `Δ${driftCount}` : 'DRIFT',
        }
      : status === 'CANNOT_VERIFY'
      ? { arcCls: 'cp-ring-arc-unknown', dash: '44 132', label: 'HOLD' }
      : { arcCls: 'cp-ring-arc-none', dash: '18 132', label: 'NEW' };

  return (
    <div className="cp-ring-wrap" aria-hidden="true">
      <svg className="cp-ring-svg" viewBox="0 0 56 56">
        <circle className="cp-ring-track" cx="28" cy="28" r="21" />
        <circle
          className={ringMeta.arcCls}
          cx="28"
          cy="28"
          r="21"
          strokeDasharray={ringMeta.dash}
          transform="rotate(-90 28 28)"
        />
        <text className="cp-ring-label" x="28" y="28">
          {ringMeta.label}
        </text>
      </svg>
    </div>
  );
}

function MerkleTreeDiagram({ report }) {
  const anchor = report?.liveView?.anchor;
  const deps = report?.liveView?.dependencies || [];
  const conf = report?.liveView?.confluencePages || [];
  const merkle = report?.merkle;
  if (!merkle) return null;

  const leaves = [
    {
      label: `Anchor: ${anchor?.key || 'Issue'}`,
      sub: anchor?.descriptionChanged || anchor?.summaryChanged ? 'Mutated' : 'Verified',
      drifted: Boolean(anchor?.descriptionChanged || anchor?.summaryChanged),
    },
    ...deps.slice(0, 2).map((d) => ({
      label: `Blocker: ${d.key || `#${d.id}`}`,
      sub: d.changedFields?.length ? d.changedFields.join(',') : d.statusName,
      drifted: Boolean(d.isNewSinceCheckpoint || d.changedFields?.length),
    })),
    ...conf.slice(0, 1).map((p) => ({
      label: `Spec: v${p.versionNumber}`,
      sub: truncateText(p.title, 16),
      drifted: Boolean(p.isNewSinceCheckpoint || p.changedBadges?.length),
    })),
  ].slice(0, 4);

  const rootCls =
    report.status === 'UNCHANGED'
      ? 'cp-svg-node-same'
      : report.status === 'REVIEW_REQUIRED'
      ? 'cp-svg-node-changed'
      : report.status === 'CANNOT_VERIFY'
      ? 'cp-svg-node-unknown'
      : 'cp-svg-node-none';

  return (
    <svg
      className="cp-merkle-svg"
      viewBox="0 0 640 165"
      role="img"
      aria-label="Binary SHA-256 Merkle tree commitment diagram"
    >
      {leaves.map((lf, idx) => {
        const spacing = 152;
        const startX = 320 - ((leaves.length - 1) * spacing) / 2 - 68;
        const x = startX + idx * spacing;
        const y = 104;
        const edgeCls = lf.drifted
          ? 'cp-svg-bezier-changed'
          : report.status === 'UNCHANGED'
          ? 'cp-svg-bezier-same'
          : 'cp-svg-bezier';
        return (
          <g key={`mk-${idx}`}>
            <path
              d={`M ${x + 68} ${y} C ${x + 68} 76, 320 82, 320 56`}
              className={edgeCls}
            />
            <rect
              x={x}
              y={y}
              width="136"
              height="44"
              rx="6"
              className={
                lf.drifted
                  ? 'cp-svg-node-changed'
                  : report.status === 'UNCHANGED'
                  ? 'cp-svg-node-same'
                  : 'cp-svg-node-none'
              }
            />
            <text x={x + 10} y={y + 18} className="cp-svg-title">
              {truncateText(lf.label, 19)}
            </text>
            <text x={x + 10} y={y + 34} className="cp-svg-sub">
              {truncateText(lf.sub, 20)}
            </text>
          </g>
        );
      })}
      <rect x="200" y="12" width="240" height="44" rx="8" className={rootCls} />
      <text x="214" y="30" className="cp-svg-title">
        {`Merkle Root · ${merkle.receiptId || 'Pending'}`}
      </text>
      <text x="214" y="46" className="cp-svg-sub">
        {`${merkle.currentRoot ? `${merkle.currentRoot.slice(0, 18)}…` : '—'} (${merkle.leafCount || leaves.length} leaves)`}
      </text>
    </svg>
  );
}

function ConnectedTopologySvg({ report, issueKey, onOpenIssue, onOpenConfluence }) {
  const [selectedNodeId, setSelectedNodeId] = useState(null);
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
            fullTitle: parent.summary,
            jiraKey: parent.key,
            detail:
              parent.changedFields?.length > 0
                ? `Changed: ${parent.changedFields.join(', ')}`
                : `Status: ${parent.statusName}`,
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
      fullTitle: pg.title,
      webui: pg.webui,
      detail:
        pg.changedBadges?.length > 0
          ? pg.changedBadges.join(' · ')
          : `Confluence Page #${pg.id} · Version ${pg.versionNumber}`,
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

  const centerX = 240;
  const centerY = 128;
  const boxW = 160;
  const boxH = 54;

  const nodeCatalog = new Map();
  nodeCatalog.set('anchor', {
    kind: 'Anchor Work Item',
    label: issueKey || anchor.key || `#${anchor.id}`,
    fullTitle: anchor.summary,
    detail: `Status: ${anchor.statusName || 'Active'} · ${anchor.adfSections?.length ?? 0} ADF sections · SHA-256 ${anchor.currentDescriptionFingerprint || '—'}`,
    drifted: anchorDrifted,
    jiraKey: issueKey || anchor.key,
  });
  for (const tn of topNodes) {
    nodeCatalog.set(tn.id, {
      kind: tn.kind === 'conf' ? 'Confluence Specification' : 'Parent Work Item',
      label: tn.title,
      fullTitle: tn.fullTitle,
      detail: tn.detail,
      drifted: tn.drifted,
      jiraKey: tn.jiraKey,
      webui: tn.webui,
    });
  }
  for (const dep of [...inbound, ...outbound]) {
    const drifted = dep.isNewSinceCheckpoint || dep.changedFields?.length > 0;
    nodeCatalog.set(`dep-${dep.id}`, {
      kind: `Direct Dependency (${dep.direction})`,
      label: dep.key || `#${dep.id}`,
      fullTitle: dep.summary,
      detail: drifted
        ? `Drift detected: ${dep.isNewSinceCheckpoint ? 'newly added link' : dep.changedFields.join(', ')}`
        : `Status: ${dep.statusName} · Verified match`,
      drifted,
      jiraKey: dep.key,
    });
  }
  for (const st of bottomSubs) {
    const drifted = st.isNewSinceCheckpoint || st.changedFields?.length > 0;
    nodeCatalog.set(`sub-${st.id}`, {
      kind: 'Direct Subtask',
      label: st.key || `#${st.id}`,
      fullTitle: st.summary,
      detail: drifted
        ? `Drift detected: ${st.isNewSinceCheckpoint ? 'new subtask' : st.changedFields.join(', ')}`
        : `Status: ${st.statusName}`,
      drifted,
      jiraKey: st.key,
    });
  }

  const inspected = selectedNodeId ? nodeCatalog.get(selectedNodeId) : nodeCatalog.get('anchor');
  const edgeClassFor = (drifted) =>
    drifted
      ? 'cp-svg-bezier-changed'
      : report.status === 'UNCHANGED'
      ? 'cp-svg-bezier-same'
      : 'cp-svg-bezier';

  return (
    <div className="cp-topology-wrap">
      <svg
        className="cp-topology-svg"
        viewBox="0 0 640 314"
        role="img"
        aria-label="Interactive connected Jira hierarchy, blockers, and Confluence specification topology"
      >
        {/* Top Tier: Parent Epic/Story + Linked Confluence Specs */}
        {topNodes.map((tn, idx) => {
          const spacing = 160;
          const startX = 320 - ((topNodes.length - 1) * spacing) / 2 - 75;
          const x = startX + idx * spacing;
          const y = 14;
          const isSel = selectedNodeId === tn.id;
          return (
            <g
              key={tn.id}
              className="cp-svg-clickable"
              onClick={() => setSelectedNodeId(tn.id)}
            >
              <path
                d={`M ${x + 75} ${y + 44} C ${x + 75} ${y + 82}, ${centerX + boxW / 2} ${centerY - 36}, ${centerX + boxW / 2} ${centerY}`}
                className={edgeClassFor(tn.drifted)}
              />
              <rect
                x={x}
                y={y}
                width="150"
                height="44"
                rx="7"
                className={`${tn.drifted ? 'cp-svg-node-changed' : 'cp-svg-node-info'}${isSel ? ' cp-svg-node-selected' : ''}`}
              />
              <text x={x + 10} y={y + 17} className="cp-svg-title">
                {tn.title}
              </text>
              <text x={x + 10} y={y + 33} className="cp-svg-sub">
                {tn.sub}
              </text>
            </g>
          );
        })}

        {/* Left Tier: Upstream Blockers */}
        {inbound.map((dep, idx) => {
          const stepY = Math.min(46, 178 / Math.max(1, inbound.length));
          const startY = centerY + 27 - ((inbound.length - 1) * stepY) / 2 - 20;
          const x = 12;
          const y = startY + idx * stepY;
          const drifted = dep.isNewSinceCheckpoint || dep.changedFields?.length > 0;
          const nid = `dep-${dep.id}`;
          const isSel = selectedNodeId === nid;
          return (
            <g
              key={`in-${dep.id}`}
              className="cp-svg-clickable"
              onClick={() => setSelectedNodeId(nid)}
            >
              <path
                d={`M ${x + 154} ${y + 20} C ${x + 196} ${y + 20}, ${centerX - 40} ${centerY + boxH / 2}, ${centerX} ${centerY + boxH / 2}`}
                className={edgeClassFor(drifted)}
              />
              <rect
                x={x}
                y={y}
                width="154"
                height="40"
                rx="7"
                className={`${
                  drifted
                    ? 'cp-svg-node-changed'
                    : report.status === 'NO_CHECKPOINT'
                    ? 'cp-svg-node-none'
                    : 'cp-svg-node-same'
                }${isSel ? ' cp-svg-node-selected' : ''}`}
              />
              <text x={x + 10} y={y + 16} className="cp-svg-title">
                {`${dep.key || `#${dep.id}`} · ${truncateText(dep.statusName, 10)}`}
              </text>
              <text x={x + 10} y={y + 31} className="cp-svg-sub">
                {drifted
                  ? `Drift: ${dep.isNewSinceCheckpoint ? 'new link' : dep.changedFields.join(',')}`
                  : truncateText(dep.summary, 21)}
              </text>
            </g>
          );
        })}

        {/* Center Anchor Node */}
        <g
          className="cp-svg-clickable"
          onClick={() => setSelectedNodeId('anchor')}
        >
          <rect
            x={centerX}
            y={centerY}
            width={boxW}
            height={boxH}
            rx="9"
            className={`${anchorNodeClass}${selectedNodeId === 'anchor' ? ' cp-svg-node-selected' : ''}`}
          />
          <text x={centerX + 12} y={centerY + 21} className="cp-svg-title">
            {`${issueKey || anchor.key || `#${anchor.id}`} (Anchor)`}
          </text>
          <text x={centerX + 12} y={centerY + 38} className="cp-svg-sub">
            {`${STATUS_META[report.status]?.label || report.status} · ${anchor.adfSections?.length ?? 0} ADF sec`}
          </text>
        </g>

        {/* Bottom Tier: Direct Subtasks */}
        {bottomSubs.map((st, idx) => {
          const spacing = 162;
          const startX = 320 - ((bottomSubs.length - 1) * spacing) / 2 - 75;
          const x = startX + idx * spacing;
          const y = 236;
          const drifted = st.isNewSinceCheckpoint || st.changedFields?.length > 0;
          const nid = `sub-${st.id}`;
          const isSel = selectedNodeId === nid;
          return (
            <g
              key={`sub-${st.id}`}
              className="cp-svg-clickable"
              onClick={() => setSelectedNodeId(nid)}
            >
              <path
                d={`M ${centerX + boxW / 2} ${centerY + boxH} C ${centerX + boxW / 2} ${centerY + boxH + 28}, ${x + 75} ${y - 26}, ${x + 75} ${y}`}
                className={edgeClassFor(drifted)}
              />
              <rect
                x={x}
                y={y}
                width="150"
                height="40"
                rx="7"
                className={`${
                  drifted
                    ? 'cp-svg-node-changed'
                    : report.status === 'NO_CHECKPOINT'
                    ? 'cp-svg-node-none'
                    : 'cp-svg-node-same'
                }${isSel ? ' cp-svg-node-selected' : ''}`}
              />
              <text x={x + 10} y={y + 16} className="cp-svg-title">
                {`Sub: ${st.key || `#${st.id}`} · ${truncateText(st.statusName, 8)}`}
              </text>
              <text x={x + 10} y={y + 31} className="cp-svg-sub">
                {drifted
                  ? `Drift: ${st.isNewSinceCheckpoint ? 'new subtask' : st.changedFields.join(',')}`
                  : truncateText(st.summary, 20)}
              </text>
            </g>
          );
        })}

        {/* Right Tier: Downstream Blocked Items */}
        {outbound.map((dep, idx) => {
          const stepY = Math.min(46, 178 / Math.max(1, outbound.length));
          const startY = centerY + 27 - ((outbound.length - 1) * stepY) / 2 - 20;
          const x = 474;
          const y = startY + idx * stepY;
          const drifted = dep.isNewSinceCheckpoint || dep.changedFields?.length > 0;
          const nid = `dep-${dep.id}`;
          const isSel = selectedNodeId === nid;
          return (
            <g
              key={`out-${dep.id}`}
              className="cp-svg-clickable"
              onClick={() => setSelectedNodeId(nid)}
            >
              <path
                d={`M ${centerX + boxW} ${centerY + boxH / 2} C ${centerX + boxW + 38} ${centerY + boxH / 2}, ${x - 38} ${y + 20}, ${x} ${y + 20}`}
                className={edgeClassFor(drifted)}
              />
              <rect
                x={x}
                y={y}
                width="154"
                height="40"
                rx="7"
                className={`${
                  drifted
                    ? 'cp-svg-node-changed'
                    : report.status === 'NO_CHECKPOINT'
                    ? 'cp-svg-node-none'
                    : 'cp-svg-node-same'
                }${isSel ? ' cp-svg-node-selected' : ''}`}
              />
              <text x={x + 10} y={y + 16} className="cp-svg-title">
                {`${dep.key || `#${dep.id}`} · ${truncateText(dep.statusName, 10)}`}
              </text>
              <text x={x + 10} y={y + 31} className="cp-svg-sub">
                {drifted
                  ? `Drift: ${dep.isNewSinceCheckpoint ? 'new link' : dep.changedFields.join(',')}`
                  : truncateText(dep.summary, 21)}
              </text>
            </g>
          );
        })}

        <text x="14" y="302" className="cp-svg-sub">
          Click any node to inspect live fingerprints &amp; open directly in Jira or Confluence
        </text>
      </svg>

      {inspected && (
        <div className="cp-inspector-card" role="region" aria-label="Selected topology node inspector">
          <div className="cp-inspector-head">
            <span className="cp-row-label">
              <span className="cp-lozenge cp-lozenge-info">{inspected.kind}</span>
              <span>{inspected.label}</span>
              {inspected.drifted && (
                <span className="cp-lozenge cp-lozenge-changed">Drifted</span>
              )}
            </span>
            {inspected.jiraKey && onOpenIssue && (
              <button
                type="button"
                className="cp-btn-link"
                onClick={() => onOpenIssue(inspected.jiraKey)}
              >
                Open in Jira →
              </button>
            )}
            {inspected.webui && onOpenConfluence && (
              <button
                type="button"
                className="cp-btn-link"
                onClick={() => onOpenConfluence(inspected.webui)}
              >
                Open in Confluence →
              </button>
            )}
          </div>
          <div className="cp-row-meta">{inspected.fullTitle}</div>
          <div className="cp-hash">{inspected.detail}</div>
        </div>
      )}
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
  const [showHashes, setShowHashes] = useState(false);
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
              <div className="cp-verdict-layout">
                <IntegrityRing status={report.status} driftCount={report.changes?.length || 0} />
                <div className="cp-verdict-main">
                  <div className="cp-banner-header">
                    <div className="cp-title-group">
                      <span className={meta.lozengeClass}>{meta.label}</span>
                      <span className="cp-verdict-title">
                        {report.status === 'UNCHANGED'
                          ? 'Connected context matches your baseline'
                          : report.status === 'REVIEW_REQUIRED'
                          ? `${report.changes?.length || 1} connected change${
                              (report.changes?.length || 1) === 1 ? '' : 's'
                            } detected`
                          : report.status === 'CANNOT_VERIFY'
                          ? 'Verification incomplete under your permissions'
                          : 'Ready to lock connected context'}
                      </span>
                    </div>
                    {report.status === 'REVIEW_REQUIRED' && report.artifacts?.recoveryDeltaBrief && (
                      <button
                        type="button"
                        className="cp-btn cp-btn-delta"
                        onClick={() =>
                          handleCopyText(
                            'Agent Recovery Delta Brief',
                            report.artifacts.recoveryDeltaBrief
                          )
                        }
                      >
                        Copy Recovery Delta
                      </button>
                    )}
                  </div>
                  <p className="cp-banner-text">{report.recommendation}</p>
                  <div className="cp-signal-strip">
                    <span className="cp-signal-item">
                      <span
                        className={
                          report.status === 'UNCHANGED'
                            ? 'cp-dot cp-dot-same'
                            : report.status === 'REVIEW_REQUIRED'
                            ? 'cp-dot cp-dot-changed'
                            : report.status === 'CANNOT_VERIFY'
                            ? 'cp-dot cp-dot-unknown'
                            : 'cp-dot cp-dot-none'
                        }
                      />
                      Workflow Gate: {report.status === 'UNCHANGED' ? 'Pass' : 'Blocked'}
                    </span>
                    <span className="cp-signal-item">
                      <span
                        className={
                          report.status === 'UNCHANGED'
                            ? 'cp-dot cp-dot-same'
                            : 'cp-dot cp-dot-none'
                        }
                      />
                      CI Merkle Proof: {report.status === 'UNCHANGED' ? 'Verified' : 'Held'}
                    </span>
                    {liveConf.length > 0 && (
                      <span className="cp-signal-item">
                        <span className="cp-dot cp-dot-info" />
                        Confluence Spec Lock: {liveConf.length} Page{liveConf.length === 1 ? '' : 's'}
                      </span>
                    )}
                    <span className="cp-signal-item">
                      <span className="cp-dot cp-dot-info" />
                      Rovo &amp; MCP v2 Active
                    </span>
                    {report.reasonCodes?.length > 0 && (
                      <span className="cp-hash">Reason: {report.reasonCodes.join(', ')}</span>
                    )}
                  </div>
                </div>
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
                  <div className="cp-header-controls">
                    <button
                      type="button"
                      className="cp-btn-link"
                      onClick={() => setShowHashes((v) => !v)}
                    >
                      {showHashes ? 'Hide hashes' : 'Show hashes'}
                    </button>
                    <button
                      type="button"
                      className="cp-btn-link"
                      onClick={() => setShowDescriptions((v) => !v)}
                    >
                      {showDescriptions ? 'Hide previews' : 'Show previews'}
                    </button>
                  </div>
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
                  {showHashes && liveAnchor.capturedSummaryFingerprint && (
                    <div className="cp-hash">
                      SHA-256: {liveAnchor.capturedSummaryFingerprint} → {liveAnchor.currentSummaryFingerprint}
                    </div>
                  )}
                </div>

                {/* Task Description + Structural ADF Pinpointing */}
                <div className="cp-row">
                  <div className="cp-row-top">
                    <span className="cp-row-label">
                      Specification ({liveAnchor.adfSections?.length ?? 0} ADF sections)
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
                  {showHashes && liveAnchor.capturedDescriptionFingerprint && (
                    <div className="cp-hash">
                      SHA-256: {liveAnchor.capturedDescriptionFingerprint} → {liveAnchor.currentDescriptionFingerprint}
                    </div>
                  )}

                  {Array.isArray(liveAnchor.adfSections) && liveAnchor.adfSections.length > 0 && (
                    <div className="cp-heatmap-grid" aria-label="ADF structural section status heatmap">
                      {liveAnchor.adfSections.map((sec, sIdx) => {
                        const heading = sec.headingText || sec.heading || `Section ${sIdx + 1}`;
                        const secDrifted = Boolean(
                          report.structuralDiff?.sectionDiffs?.some(
                            (sd) => sd.liveHeading === heading || sd.ordinal === sIdx
                          )
                        );
                        const chipCls = secDrifted
                          ? 'cp-sec-chip cp-sec-chip-changed'
                          : report.status === 'UNCHANGED' ||
                            (report.status === 'REVIEW_REQUIRED' && !secDrifted)
                          ? 'cp-sec-chip cp-sec-chip-same'
                          : 'cp-sec-chip';
                        return (
                          <span className={chipCls} key={`sec-${sIdx}`}>
                            {secDrifted ? '▲' : '●'} {heading}
                          </span>
                        );
                      })}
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
                    onOpenIssue={handleOpenIssue}
                    onOpenConfluence={handleOpenConfluence}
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
                    <MerkleTreeDiagram report={report} />
                    <div className="cp-hash">
                      Baseline Merkle Root: {report.merkle.baselineRoot || '(No baseline captured yet)'}
                    </div>
                    <div className="cp-hash">
                      Live Verified Root: {report.merkle.currentRoot || '—'} ({report.merkle.leafCount} Merkle leaves)
                    </div>
                  </div>
                )}

                {report.artifacts?.recoveryDeltaBrief && (
                  <div className="cp-row">
                    <div className="cp-row-top">
                      <span className="cp-row-label">
                        Incremental Recovery Delta Brief (Re-Align Coding Agent)
                      </span>
                      <button
                        type="button"
                        className="cp-btn cp-btn-delta"
                        onClick={() =>
                          handleCopyText(
                            'Agent Recovery Delta Brief',
                            report.artifacts.recoveryDeltaBrief
                          )
                        }
                      >
                        Copy Recovery Delta
                      </button>
                    </div>
                    <pre className="cp-preview">{report.artifacts.recoveryDeltaBrief}</pre>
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
