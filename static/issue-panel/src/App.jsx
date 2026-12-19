import React, { useEffect, useState, useCallback, useRef } from 'react';
import { invoke, view, router } from '@forge/bridge';
import { verifyReceiptInBrowser } from './merkleVerifierBrowser.js';
import { buildJudgeSandboxReport } from './judgeSandboxFixtures.js';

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

const PRESET_SLOTS = ['coding-agent', 'pre-pr', 'qa-handoff', 'default'];
const VALID_JIRA_KEY = /^[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}$/i;

function formatTimestamp(iso) {
  if (!iso || typeof iso !== 'string') return '—';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toISOString().replace('T', ' ').replace(/\.\d{3}Z$/, ' UTC');
}

function formatRelativeTime(iso) {
  if (!iso || typeof iso !== 'string') return null;
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return null;
  const diffSec = Math.max(0, Math.floor((Date.now() - ms) / 1000));
  if (diffSec < 45) return 'just now';
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return `${Math.floor(diffSec / 86400)}d ago`;
}

function isTeamSlotName(slot) {
  const s = String(slot || 'default').toLowerCase();
  return s !== 'default' && !s.startsWith('personal');
}

function isAnchorNodeDrifted(anchor) {
  return Boolean(
    anchor?.summaryChanged ||
      anchor?.descriptionChanged ||
      anchor?.dependencySetChanged ||
      anchor?.confluenceSetChanged ||
      anchor?.parentLinkChanged ||
      anchor?.subtaskSetChanged
  );
}

function describeUnknownReportReason(reasonCodes = [], fallbackRecommendation = '') {
  const codes = Array.isArray(reasonCodes) ? reasonCodes : [];
  if (codes.includes('EXPIRED_BASELINE')) {
    return {
      title: 'Baseline expired (>30-day TTL)',
      recommendation:
        'This checkpoint exceeded the 30-day freshness TTL. Re-verify current requirements and replace the checkpoint before handing off or transitioning.',
    };
  }
  if (
    codes.includes('FIELD_SIZE_EXCEEDED') ||
    codes.includes('DEPENDENCY_LIMIT_EXCEEDED') ||
    codes.includes('SUBTASK_LIMIT_EXCEEDED') ||
    codes.includes('CONFLUENCE_LIMIT_EXCEEDED')
  ) {
    return {
      title: 'Scope bounds exceeded — fail-closed',
      recommendation:
        'Work-item size or linked-graph count exceeded deterministic verification bounds. Reduce scope or verify manually before proceeding.',
    };
  }
  if (codes.includes('TRANSIENT_API_ERROR')) {
    return {
      title: 'Temporary API timeout or rate limit',
      recommendation:
        'A Jira or Confluence API request timed out or hit a temporary rate limit. Click Re-check to retry verification.',
    };
  }
  if (codes.includes('CONCURRENT_MODIFICATION')) {
    return {
      title: 'Concurrent edit detected mid-check',
      recommendation:
        'The work item or its links changed while verification was in flight. Click Re-check for a clean atomic snapshot.',
    };
  }
  if (codes.includes('INVALID_BASELINE')) {
    return {
      title: 'Stored baseline integrity error',
      recommendation:
        'The stored baseline record failed integrity validation. Replace the checkpoint to establish a clean baseline.',
    };
  }
  return {
    title: 'Cannot verify context',
    recommendation: fallbackRecommendation,
  };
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
      sub: isAnchorNodeDrifted(anchor)
        ? 'Mutated'
        : report.status === 'CANNOT_VERIFY'
        ? 'Unverified'
        : 'Verified',
      drifted: isAnchorNodeDrifted(anchor),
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
    <div className="cp-svg-scroll">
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
                  : report.status === 'CANNOT_VERIFY'
                  ? 'cp-svg-node-unknown'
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
        {`${merkle.currentRoot ? `${merkle.currentRoot.slice(0, 18)}…` : '—'} (${
          (merkle.leafCount || leaves.length) > leaves.length
            ? `${leaves.length} shown + ${(merkle.leafCount || leaves.length) - leaves.length} more leaves`
            : `${merkle.leafCount || leaves.length} leaves`
        })`}
      </text>
      </svg>
    </div>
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
      pageId: pg.id,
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
  const anchorDrifted = isAnchorNodeDrifted(anchor);
  const anchorNodeClass =
    report.status === 'CANNOT_VERIFY'
      ? 'cp-svg-node-unknown'
      : anchorDrifted
      ? 'cp-svg-node-changed'
      : anchorStatusMeta.svgNodeClass;

  const topTierBottom = topNodes.length > 0 ? 58 : 12;
  const maxSideCount = Math.max(inbound.length, outbound.length);
  const sideSpanH = maxSideCount > 0 ? (maxSideCount - 1) * 48 + 40 : 0;
  const centerX = 240;
  const boxW = 160;
  const boxH = 54;
  const minCenterMidY = topTierBottom + 28 + Math.max(boxH / 2, sideSpanH / 2);
  const centerY = Math.round(minCenterMidY - boxH / 2);
  const sideBottomY =
    maxSideCount > 0 ? Math.round(centerY + boxH / 2 + sideSpanH / 2) : centerY + boxH;
  const contentBottomY = Math.max(centerY + boxH, sideBottomY);
  const bottomTierY = contentBottomY + 34;
  const svgTotalHeight =
    bottomSubs.length > 0 ? bottomTierY + 40 + 36 : contentBottomY + 38;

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
      pageId: tn.pageId,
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
        : report.status === 'CANNOT_VERIFY'
        ? `Status: ${dep.statusName} · Unverified`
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

  const allInboundCount = deps.filter((d) => d.direction.includes('is blocked by')).length;
  const allOutboundCount = deps.filter((d) => !d.direction.includes('is blocked by')).length;
  const hiddenNodeCount =
    Math.max(0, allInboundCount - inbound.length) +
    Math.max(0, allOutboundCount - outbound.length) +
    Math.max(0, confPages.length - 3) +
    Math.max(0, subtasks.length - 3);

  return (
    <div className="cp-topology-wrap">
      <div className="cp-svg-scroll">
      <svg
        className="cp-topology-svg"
        viewBox={`0 0 640 ${svgTotalHeight}`}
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
          const stepY = 48;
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
                    : report.status === 'CANNOT_VERIFY'
                    ? 'cp-svg-node-unknown'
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
          const y = bottomTierY;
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
                    : report.status === 'CANNOT_VERIFY'
                    ? 'cp-svg-node-unknown'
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
          const stepY = 48;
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
                    : report.status === 'CANNOT_VERIFY'
                    ? 'cp-svg-node-unknown'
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

        <text x="14" y={svgTotalHeight - 12} className="cp-svg-sub">
          {hiddenNodeCount > 0
            ? `Showing primary graph (+${hiddenNodeCount} additional nodes verified in Overview) · Click any node to inspect`
            : 'Click any node to inspect live fingerprints & open directly in Jira or Confluence'}
        </text>
      </svg>
      </div>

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
            {(inspected.webui || inspected.pageId) && onOpenConfluence && (
              <button
                type="button"
                className="cp-btn-link"
                onClick={() => onOpenConfluence(inspected.webui, inspected.pageId)}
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
  initialTab = 'scope',
}) {
  const [selectedSlot, setSelectedSlot] = useState(initialReport?.slot || 'coding-agent');
  const [activeTab, setActiveTab] = useState(initialTab);
  const [report, setReport] = useState(initialReport);
  const [issueKey, setIssueKey] = useState(initialIssueKey);
  const [busyAction, setBusyAction] = useState(initialReport ? null : 'loading');
  const [errorMsg, setErrorMsg] = useState(null);
  const [confirmMode, setConfirmMode] = useState(null);
  const [showHashes, setShowHashes] = useState(false);
  const [copiedBanner, setCopiedBanner] = useState(null);
  const [sandboxStep, setSandboxStep] = useState(null);
  const [merkleCheckResult, setMerkleCheckResult] = useState(null);
  const inFlightRef = useRef(false);
  const lastAutoSyncMsRef = useRef(0);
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
    (actionLabel = 'recheck', targetSlot = selectedSlot, recordAudit = false, autoSelectActive = false) =>
      runExclusive(actionLabel, async () => {
        const resolverMethod = recordAudit ? 'recheck' : 'getStatus';
        const res = await bridge.invoke(resolverMethod, { slot: targetSlot });
        if (res?.issueKey) setIssueKey(res.issueKey);
        if (res?.report) {
          if (
            autoSelectActive &&
            res.report.status === 'NO_CHECKPOINT' &&
            Array.isArray(res.report.availableSlots) &&
            res.report.availableSlots.length > 0
          ) {
            const preferred =
              res.report.availableSlots.find((s) => s.slot === 'coding-agent')?.slot ||
              res.report.availableSlots[0].slot;
            if (preferred && preferred !== targetSlot) {
              setSelectedSlot(preferred);
              const second = await bridge.invoke('getStatus', { slot: preferred });
              if (second?.issueKey) setIssueKey(second.issueKey);
              if (second?.report) {
                setReport(second.report);
                return;
              }
            }
          }
          setReport(res.report);
        } else {
          setErrorMsg('Received an unexpected response from resolver.');
        }
      }),
    [bridge, runExclusive, selectedSlot]
  );

  useEffect(() => {
    if (!initialReport) {
      loadStatus('loading', selectedSlot, false, true);
    }
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // v9.0 Zero-Click Live Sync: silently re-verifies when developer/judge switches back
  // from editing a Confluence spec or Jira blocker tab (zero spinner flash, throttled 2.5s).
  useEffect(() => {
    if (initialReport || typeof window === 'undefined' || typeof document === 'undefined') {
      return undefined;
    }
    let obsolete = false;
    const silentSync = async () => {
      if (document.visibilityState === 'hidden') return;
      if (inFlightRef.current || sandboxStep !== null || confirmMode !== null) return;
      const now = Date.now();
      if (now - lastAutoSyncMsRef.current < 2500) return;
      lastAutoSyncMsRef.current = now;
      try {
        const res = await bridge.invoke('getStatus', { slot: selectedSlot });
        if (obsolete || inFlightRef.current || res?.report?.slot !== selectedSlot) return;
        if (res?.issueKey) setIssueKey(res.issueKey);
        if (res?.report) setReport(res.report);
      } catch {
        if (!obsolete && !inFlightRef.current) setErrorMsg('Refresh failed. Showing the previous check. Recheck before handoff.');
      }
    };
    window.addEventListener('focus', silentSync);
    document.addEventListener('visibilitychange', silentSync);
    return () => {
      obsolete = true;
      window.removeEventListener('focus', silentSync);
      document.removeEventListener('visibilitychange', silentSync);
    };
  }, [bridge, confirmMode, initialReport, sandboxStep, selectedSlot]);

  useEffect(() => {
    setMerkleCheckResult(null);
  }, [selectedSlot, sandboxStep, report?.merkle?.currentRoot]);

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
        setConfirmMode(null);
        const latest = await bridge.invoke('getStatus', { slot: selectedSlot });
        if (latest?.report?.slot === selectedSlot) setReport(latest.report);
        setErrorMsg('A checkpoint already exists. Review the current baseline before replacing it.');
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
        expectedCapture: report?.checkpointAt, expectedLiveRoot: report?.merkle?.currentRoot,
      });
      if (res?.issueKey) setIssueKey(res.issueKey);
      if (res?.ok && res.report) {
        setReport(res.report);
        setConfirmMode(null);
      } else {
        if (res?.report) setReport(res.report);
        setConfirmMode(null);
        setErrorMsg(res?.message || 'Replacement stopped. Recheck live data and permissions.');
      }
    });

  const handleConfirmDelete = () =>
    runExclusive('delete', async () => {
      const res = await bridge.invoke('deleteCheckpoint', { slot: selectedSlot, expectedCapture:report?.checkpointAt });
      if (!res?.ok) setErrorMsg('Deletion denied. Recheck the issue and confirm ownership or project administrator access.');
      if (res?.issueKey) setIssueKey(res.issueKey);
      if (res?.report) setReport(res.report);
      setConfirmMode(null);
    });

  const handleOpenIssue = (key) => {
    if (sandboxStep) return;
    if (!key || !VALID_JIRA_KEY.test(key)) return;
    if (bridge.router?.open) {
      bridge.router
        .open({ target: 'issue', issueKey: key })
        .catch(() => bridge.router.open(`/browse/${encodeURIComponent(key)}`).catch(() => {}));
    }
  };

  const handleOpenConfluence = (webuiPath, pageId = null) => {
    if (sandboxStep) return;
    if (!bridge.router?.open) return;
    if (pageId && /^[0-9]{1,20}$/.test(String(pageId))) {
      bridge.router
        .open({ target: 'contentView', contentId: String(pageId) })
        .catch(() => {
          if (typeof webuiPath === 'string' && webuiPath.startsWith('/')) {
            const pathWithWiki = webuiPath.startsWith('/wiki/') ? webuiPath : `/wiki${webuiPath}`;
            bridge.router.open(pathWithWiki).catch(() => {});
          }
        });
      return;
    }
    if (typeof webuiPath !== 'string' || !webuiPath.startsWith('/')) return;
    const pathWithWiki = webuiPath.startsWith('/wiki/') ? webuiPath : `/wiki${webuiPath}`;
    bridge.router.open(pathWithWiki).catch(() => {});
  };

  const handleCopyText = async (label, text) => {
    const ok = await copyTextSafe(text);
    setCopiedBanner(
      ok
        ? `Copied ${label} to clipboard.`
        : `Clipboard restricted by browser — select and copy from the ${label} box below.`
    );
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setCopiedBanner(null), 3000);
  };

  const activeReport = sandboxStep
    ? buildJudgeSandboxReport(sandboxStep, issueKey || report?.scope?.anchorKey || 'CHK-2')
    : report;

  const activeStatus = activeReport?.status || 'CANNOT_VERIFY';
  const meta = STATUS_META[activeStatus] || STATUS_META.CANNOT_VERIFY;
  const hasBaseline =
    !sandboxStep &&
    (Boolean(activeReport?.checkpointAt) ||
      Boolean(activeReport?.reasonCodes?.includes('INVALID_BASELINE')));
  // A failed live read cannot supply the reviewed root for a team replacement.
  const missingReview = !sandboxStep && activeStatus === 'CANNOT_VERIFY' &&
    !activeReport?.merkle?.currentRoot && !activeReport?.reasonCodes?.includes('INVALID_BASELINE');
  const allowDeletePrompt = hasBaseline && !(missingReview && isTeamSlotName(selectedSlot));
  const isBusy = busyAction !== null;
  const liveAnchor = activeReport?.liveView?.anchor || null;
  const liveParent = activeReport?.liveView?.parent || null;
  const liveSubtasks = activeReport?.liveView?.subtasks || [];
  const liveDeps = activeReport?.liveView?.dependencies || [];
  const liveConf = activeReport?.liveView?.confluencePages || [];
  const capturedSlotSet = new Set((activeReport?.availableSlots || []).map((s) => s.slot));
  const allSlotNames = Array.from(new Set([...PRESET_SLOTS, ...capturedSlotSet]));
  const totalGraphNodes =
    1 + (liveParent ? 1 : 0) + liveSubtasks.length + liveDeps.length + liveConf.length;

  // Build clean human-readable items split into "Needs review" vs "Unchanged / Monitored"
  const driftedItems = [];
  const steadyItems = [];

  if (liveAnchor) {
    const anchorDrifted = isAnchorNodeDrifted(liveAnchor);
    const anchorDiffNotes = [];
    if (liveAnchor.summaryChanged) {
      anchorDiffNotes.push('Task summary edited');
    }
    if (liveAnchor.dependencySetChanged) {
      anchorDiffNotes.push('Direct blocking dependency links added or removed');
    }
    if (liveAnchor.confluenceSetChanged) {
      anchorDiffNotes.push('Linked Confluence specification pages added or removed');
    }
    if (liveAnchor.parentLinkChanged && !liveParent) {
      anchorDiffNotes.push('Parent Epic or Story unlinked');
    }
    if (liveAnchor.subtaskSetChanged) {
      anchorDiffNotes.push('Direct subtask list modified');
    }
    if (activeReport?.structuralDiff?.facetChanges?.length > 0) {
      for (const fc of activeReport.structuralDiff.facetChanges) {
        anchorDiffNotes.push(fc.label);
      }
    }
    if (activeReport?.structuralDiff?.sectionDiffs?.length > 0) {
      for (const sd of activeReport.structuralDiff.sectionDiffs) {
        if (sd.changeType === 'sections_removed') {
          anchorDiffNotes.push(`${sd.removedCount} section(s) removed`);
        } else if (sd.changeType === 'section_added') {
          anchorDiffNotes.push(`New section "${sd.liveHeading}" added`);
        } else {
          anchorDiffNotes.push(`Section "${sd.liveHeading}" updated`);
        }
      }
    }
    const secCount = liveAnchor.adfSections?.length ?? 0;
    const anchorCard = {
      key: 'anchor-spec',
      kind: 'anchor',
      title: 'Task specification',
      subtitle: liveAnchor.summary,
      meta: secCount > 0 ? `${secCount} section${secCount === 1 ? '' : 's'}` : null,
      diffNotes: anchorDiffNotes,
      badges: anchorDrifted ? ['Changed'] : [],
      drifted: anchorDrifted,
      hashes:
        showHashes && (liveAnchor.capturedDescriptionFingerprint || liveAnchor.capturedSummaryFingerprint)
          ? `SHA-256: ${liveAnchor.capturedDescriptionFingerprint || liveAnchor.capturedSummaryFingerprint} → ${liveAnchor.currentDescriptionFingerprint || liveAnchor.currentSummaryFingerprint}`
          : null,
    };
    if (anchorDrifted) driftedItems.push(anchorCard);
    else steadyItems.push(anchorCard);
  }

  for (const pg of liveConf) {
    const hasConfDrift = Boolean(pg.isNewSinceCheckpoint || pg.changedBadges?.length > 0);
    const confDiffNotes = [];
    if (pg.structuralDiff?.facetChanges?.length > 0) {
      for (const fc of pg.structuralDiff.facetChanges) {
        confDiffNotes.push(fc.label);
      }
    }
    if (pg.structuralDiff?.sectionDiffs?.length > 0) {
      for (const sd of pg.structuralDiff.sectionDiffs) {
        if (sd.changeType === 'sections_removed') {
          confDiffNotes.push(`${sd.removedCount} section(s) removed`);
        } else if (sd.changeType === 'section_added') {
          confDiffNotes.push(`Section "${sd.liveHeading}" added`);
        } else {
          confDiffNotes.push(`Section "${sd.liveHeading}" updated`);
        }
      }
    }
    const confBadges = [];
    if (pg.isNewSinceCheckpoint) confBadges.push('New spec');
    if (pg.changedBadges?.length) confBadges.push(...pg.changedBadges);
    const confCard = {
      key: `conf-${pg.id}`,
      kind: 'confluence',
      title: pg.title || `Confluence #${pg.id}`,
      linkLabel: pg.title || `Confluence #${pg.id}`,
      onOpen: pg.webui || pg.id ? () => handleOpenConfluence(pg.webui, pg.id) : null,
      subtitle: `Confluence · v${pg.versionNumber}${pg.adfSectionCount > 0 ? ` · ${pg.adfSectionCount} sections` : ''}`,
      diffNotes: confDiffNotes,
      badges: confBadges,
      drifted: hasConfDrift,
    };
    if (hasConfDrift) driftedItems.push(confCard);
    else steadyItems.push(confCard);
  }

  if (liveParent) {
    const parentDrifted = Boolean(
      liveAnchor?.parentLinkChanged ||
        liveParent.isNewSinceCheckpoint ||
        liveParent.changedFields?.length > 0
    );
    const parentBadges = [];
    if (liveAnchor?.parentLinkChanged || liveParent.isNewSinceCheckpoint) {
      parentBadges.push('Parent re-linked');
    }
    if (liveParent.changedFields?.length) {
      for (const f of liveParent.changedFields) parentBadges.push(`${f} changed`);
    }
    const parentCard = {
      key: `parent-${liveParent.id}`,
      kind: 'jira',
      keyBadge: liveParent.key || `#${liveParent.id}`,
      onOpen: liveParent.key ? () => handleOpenIssue(liveParent.key) : null,
      title: liveParent.summary,
      subtitle: `Parent · ${liveParent.statusName}`,
      diffNotes: [],
      badges: parentBadges,
      drifted: parentDrifted,
    };
    if (parentDrifted) driftedItems.push(parentCard);
    else steadyItems.push(parentCard);
  }

  for (const dep of liveDeps) {
    const depDrifted = Boolean(dep.isNewSinceCheckpoint || dep.changedFields?.length > 0);
    const depBadges = [];
    if (dep.isNewSinceCheckpoint) depBadges.push('New link');
    if (dep.changedFields?.length) {
      for (const f of dep.changedFields) depBadges.push(`${f} changed`);
    }
    const depCard = {
      key: `dep-${dep.id}`,
      kind: 'jira',
      keyBadge: dep.key || `Issue #${dep.id}`,
      onOpen: dep.key ? () => handleOpenIssue(dep.key) : null,
      title: dep.summary,
      subtitle: `${dep.direction} · ${dep.statusName}`,
      diffNotes: [],
      badges: depBadges,
      drifted: depDrifted,
    };
    if (depDrifted) driftedItems.push(depCard);
    else steadyItems.push(depCard);
  }

  for (const st of liveSubtasks) {
    const subDrifted = Boolean(st.isNewSinceCheckpoint || st.changedFields?.length > 0);
    const subBadges = [];
    if (st.isNewSinceCheckpoint) subBadges.push('New subtask');
    if (st.changedFields?.length) {
      for (const f of st.changedFields) subBadges.push(`${f} changed`);
    }
    const subCard = {
      key: `sub-${st.id}`,
      kind: 'jira',
      keyBadge: st.key || `Subtask #${st.id}`,
      onOpen: st.key ? () => handleOpenIssue(st.key) : null,
      title: st.summary,
      subtitle: `Subtask · ${st.statusName}`,
      diffNotes: [],
      badges: subBadges,
      drifted: subDrifted,
    };
    if (subDrifted) driftedItems.push(subCard);
    else steadyItems.push(subCard);
  }

  const renderContextItem = (item) => {
    const dotCls = item.drifted
      ? 'cp-dot cp-dot-changed cp-v7-item-dot'
      : activeReport?.status === 'NO_CHECKPOINT'
      ? 'cp-dot cp-dot-none cp-v7-item-dot'
      : activeReport?.status === 'CANNOT_VERIFY'
      ? 'cp-dot cp-dot-unknown cp-v7-item-dot'
      : 'cp-dot cp-dot-same cp-v7-item-dot';

    return (
      <div className="cp-v7-item" key={item.key}>
        <div className="cp-v7-item-left">
          <span className={dotCls} />
          <div className="cp-v7-item-body">
            <div className="cp-v7-item-title">
              {item.kind === 'jira' && item.keyBadge && (
                item.onOpen ? (
                  <button type="button" className="cp-btn-link" onClick={item.onOpen}>
                    {item.keyBadge}
                  </button>
                ) : (
                  <span className="cp-key-pill">{item.keyBadge}</span>
                )
              )}
              {item.kind === 'confluence' && item.onOpen ? (
                <button type="button" className="cp-btn-link" onClick={item.onOpen}>
                  {item.linkLabel}
                </button>
              ) : (
                <span>{item.title}</span>
              )}
              {item.meta && <span className="cp-v7-meta-line">{item.meta}</span>}
            </div>
            {item.subtitle && <div className="cp-v7-item-sub">{item.subtitle}</div>}
            {item.diffNotes?.length > 0 && (
              <ul className="cp-v7-diff-list">
                {item.diffNotes.map((note, idx) => (
                  <li key={`${item.key}-d-${idx}`}>{note}</li>
                ))}
              </ul>
            )}
            {item.hashes && <div className="cp-hash">{item.hashes}</div>}
          </div>
        </div>
        <div className="cp-v7-item-right">
          {item.drifted ? (
            <div className="cp-tag-list">
              {item.badges.map((b, bIdx) => (
                <span className="cp-lozenge cp-lozenge-changed" key={`${item.key}-b-${bIdx}`}>
                  {b}
                </span>
              ))}
            </div>
          ) : (
            <span className="cp-v7-meta-line">
              {activeReport?.status === 'NO_CHECKPOINT'
                ? 'Monitored'
                : activeReport?.status === 'CANNOT_VERIFY'
                ? 'Unverified'
                : 'Matched'}
            </span>
          )}
        </div>
      </div>
    );
  };

  const unknownInfo =
    activeReport?.status === 'CANNOT_VERIFY'
      ? describeUnknownReportReason(activeReport.reasonCodes, activeReport.recommendation)
      : null;

  const heroTitle =
    activeReport?.status === 'UNCHANGED'
      ? 'Context matches baseline'
      : activeReport?.status === 'REVIEW_REQUIRED'
      ? `${activeReport.changes?.length || driftedItems.length || 1} change${
          (activeReport.changes?.length || driftedItems.length || 1) === 1 ? '' : 's'
        } detected`
      : activeReport?.status === 'CANNOT_VERIFY'
      ? unknownInfo.title
      : 'No baseline locked yet';

  const heroRecommendation =
    activeReport?.status === 'CANNOT_VERIFY'
      ? unknownInfo.recommendation
      : activeReport?.recommendation;

  const gateLabel =
    activeReport?.status === 'UNCHANGED' ? 'This slot matches' : 'Review this slot';

  const displayedSlot = sandboxStep ? 'coding-agent' : selectedSlot;
  const activeScopeBadge = isTeamSlotName(displayedSlot) ? 'Team slot' : 'Personal slot';

  return (
    <div className="cp-v7-shell" aria-busy={isBusy}>
      <header className="cp-v7-header">
        <div className="cp-v7-brand">
          <h1 className="cp-v7-h1">Context Checkpoint</h1>
          <span className="cp-v7-select-wrap">
            <select
              className="cp-v7-slot-select"
              aria-label="Baseline slot"
              value={displayedSlot}
              disabled={isBusy || Boolean(sandboxStep)}
              onChange={(e) => handleSelectSlot(e.target.value)}
            >
              {allSlotNames.map((slotName) => (
                <option key={slotName} value={slotName}>
                  {capturedSlotSet.has(slotName) ? `● ${slotName}` : slotName}
                </option>
              ))}
            </select>
            <svg className="cp-v7-chevron" viewBox="0 0 12 12" aria-hidden="true">
              <path
                d="M3 4.5L6 7.5L9 4.5"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.5"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            </svg>
          </span>
          <span className="cp-key-pill">{activeScopeBadge}</span>
        </div>

        {activeReport && (
          <nav className="cp-v7-seg" aria-label="Context Checkpoint views">
            <button
              type="button"
              className={activeTab === 'scope' ? 'cp-v7-seg-btn cp-v7-seg-active' : 'cp-v7-seg-btn'}
              onClick={() => setActiveTab('scope')}
            >
              Overview
            </button>
            <button
              type="button"
              className={activeTab === 'topology' ? 'cp-v7-seg-btn cp-v7-seg-active' : 'cp-v7-seg-btn'}
              onClick={() => setActiveTab('topology')}
            >
              Graph ({totalGraphNodes})
            </button>
            <button
              type="button"
              className={activeTab === 'handoff' ? 'cp-v7-seg-btn cp-v7-seg-active' : 'cp-v7-seg-btn'}
              onClick={() => setActiveTab('handoff')}
            >
              Proof &amp; CI
            </button>
          </nav>
        )}
      </header>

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

      {confirmMode === 'replace' && !missingReview && (
        <div className="cp-confirm-box" role="region" aria-label="Confirm checkpoint replacement">
          <p className="cp-confirm-text">
            Replace slot &ldquo;{selectedSlot}&rdquo; with the current Jira specification, dependencies, and linked Confluence pages?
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

      {confirmMode === 'delete' && allowDeletePrompt && (
        <div className="cp-confirm-box" role="region" aria-label="Confirm checkpoint deletion">
          <p className="cp-confirm-text">
            {isTeamSlotName(selectedSlot)
              ? `Delete shared team checkpoint "${selectedSlot}" for this work item? This removes the active team lock across Jira Workflow Gates, Project Radar, and Confluence Bylines for all teammates.`
              : `Delete your personal checkpoint in slot "${selectedSlot}" for this work item?`}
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

      {sandboxStep && (
        <div className="cp-v9-sandbox-bar" role="region" aria-label="Interactive synthetic judge sandbox">
          <div className="cp-v9-sandbox-left">
            <span className="cp-lozenge cp-lozenge-info">Synthetic Sandbox</span>
            <span>Zero Jira writes · 30s cross-product walkthrough</span>
          </div>
          <div className="cp-v9-sandbox-steps">
            <button
              type="button"
              className={sandboxStep === 'locked' ? 'cp-btn cp-btn-primary' : 'cp-btn'}
              onClick={() => setSandboxStep('locked')}
            >
              1. Pin v3
            </button>
            <button
              type="button"
              className={sandboxStep === 'drifted' ? 'cp-btn cp-btn-primary' : 'cp-btn'}
              onClick={() => setSandboxStep('drifted')}
            >
              2. Spec v4 Drift
            </button>
            <button
              type="button"
              className={sandboxStep === 'revoked' ? 'cp-btn cp-btn-primary' : 'cp-btn'}
              onClick={() => setSandboxStep('revoked')}
            >
              3. 403 Fail-Closed
            </button>
            <button
              type="button"
              className="cp-v7-btn-ghost"
              onClick={() => setSandboxStep(null)}
            >
              Exit
            </button>
          </div>
        </div>
      )}

      {busyAction === 'loading' && !activeReport ? (
        <div className="cp-v7-hero cp-banner-none" role="status" aria-live="polite">
          <div className="cp-v7-hero-copy">
            <h2 className="cp-v7-hero-title">Checking context…</h2>
            <p className="cp-v7-hero-sub">Verifying readable issue context under your Jira permissions…</p>
          </div>
        </div>
      ) : (
        activeReport && (
          <>
            <section
              className={`cp-v7-hero ${meta.bannerClass.replace('cp-banner ', '')}`}
              role="status"
              aria-live="polite"
            >
              <div className="cp-v7-hero-left">
                <IntegrityRing status={activeReport.status} driftCount={activeReport.changes?.length || 0} />
                <div className="cp-v7-hero-copy">
                  <div className="cp-v7-hero-title-row">
                    <h2 className="cp-v7-hero-title">{heroTitle}</h2>
                    <span className={meta.lozengeClass}>{meta.label}</span>
                    {activeReport.status === 'REVIEW_REQUIRED' &&
                      activeReport.liveEventPulse?.postBaselineEventsCount > 0 && (
                        <span className="cp-v9-pulse-pill">
                          Live event synced
                        </span>
                      )}
                  </div>
                  <p className="cp-v7-hero-sub">
                    {gateLabel} · {heroRecommendation}
                  </p>
                  {(activeReport.checkpointAt || activeReport.checkedAt) && (
                    <div className="cp-v7-meta-line">
                      {activeReport.checkpointAt && (
                        <span title={formatTimestamp(activeReport.checkpointAt)}>
                          Locked {formatRelativeTime(activeReport.checkpointAt)} ({formatTimestamp(activeReport.checkpointAt)})
                        </span>
                      )}
                      {activeReport.checkedAt && (
                        <span title={formatTimestamp(activeReport.checkedAt)}>
                          {activeReport.checkpointAt ? '· ' : ''}Checked {formatRelativeTime(activeReport.checkedAt)}
                        </span>
                      )}
                    </div>
                  )}
                </div>
              </div>

              <div className="cp-v7-hero-actions">
                {sandboxStep ? (
                  sandboxStep === 'drifted' && activeReport.artifacts?.recoveryDeltaBrief ? (
                    <>
                      <button
                        type="button"
                        className="cp-btn cp-btn-delta"
                        onClick={() =>
                          handleCopyText(
                            'Agent Recovery Delta Brief',
                            activeReport.artifacts.recoveryDeltaBrief
                          )
                        }
                      >
                        Copy Recovery Delta
                      </button>
                      <button
                        type="button"
                        className="cp-btn"
                        onClick={() => setSandboxStep('locked')}
                      >
                        Re-align to baseline
                      </button>
                    </>
                  ) : (
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      onClick={() => setSandboxStep(sandboxStep === 'locked' ? 'drifted' : 'locked')}
                    >
                      {sandboxStep === 'locked' ? 'Simulate mid-sprint drift →' : 'Reset to locked v3'}
                    </button>
                  )
                ) : activeReport.status === 'NO_CHECKPOINT' ? (
                  <>
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      disabled={isBusy}
                      onClick={handleCaptureNew}
                    >
                      {busyAction === 'capture' ? 'Capturing…' : 'Capture checkpoint'}
                    </button>
                    <button
                      type="button"
                      className="cp-btn"
                      disabled={isBusy}
                      onClick={() => setSandboxStep('drifted')}
                    >
                      30s interactive tour
                    </button>
                  </>
                ) : activeReport.status === 'REVIEW_REQUIRED' && activeReport.artifacts?.recoveryDeltaBrief ? (
                  <>
                    <button
                      type="button"
                      className="cp-btn cp-btn-delta"
                      onClick={() =>
                        handleCopyText(
                          'Agent Recovery Delta Brief',
                          activeReport.artifacts.recoveryDeltaBrief
                        )
                      }
                    >
                      Copy Recovery Delta
                    </button>
                    <button
                      type="button"
                      className="cp-btn"
                      disabled={isBusy}
                      onClick={() => setConfirmMode(confirmMode === 'replace' ? null : 'replace')}
                    >
                      Replace checkpoint
                    </button>
                  </>
                ) : (
                  <>
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      disabled={isBusy}
                      onClick={() => loadStatus('recheck', selectedSlot, true)}
                    >
                      {busyAction === 'recheck' || busyAction === 'loading' ? 'Checking…' : 'Re-check'}
                    </button>
                    {hasBaseline && !missingReview && (
                      <button
                        type="button"
                        className="cp-btn"
                        disabled={isBusy}
                        onClick={() => setConfirmMode(confirmMode === 'replace' ? null : 'replace')}
                      >
                        Replace checkpoint
                      </button>
                    )}
                  </>
                )}
              </div>
            </section>

            {activeReport.unavailableNotice && (
              <div className="cp-unavailable-box" role="alert">
                {activeReport.unavailableNotice}
                {missingReview && hasBaseline && (
                  <span> Check access to linked Jira and Confluence items, then select Re-check. Replacement needs a complete review.</span>
                )}
              </div>
            )}

            {activeTab === 'scope' && liveAnchor && (
              <>
                {driftedItems.length > 0 && (
                  <section className="cp-v7-section" aria-label="Changed items needing review">
                    <div className="cp-v7-kicker">
                      Needs review ({driftedItems.length})
                    </div>
                    <div className="cp-v7-list">
                      {driftedItems.map(renderContextItem)}
                    </div>
                  </section>
                )}

                {driftedItems.length > 0 && steadyItems.length > 0 ? (
                  <details className="cp-v7-disclosure">
                    <summary>
                      ▸ {steadyItems.length} unchanged item{steadyItems.length === 1 ? '' : 's'}
                    </summary>
                    <div className="cp-v7-list">
                      {steadyItems.map(renderContextItem)}
                    </div>
                  </details>
                ) : steadyItems.length > 0 ? (
                  <section className="cp-v7-section" aria-label="Monitored context items">
                    <div className="cp-v7-kicker">
                      {activeReport.status === 'NO_CHECKPOINT'
                        ? `Will monitor (${steadyItems.length})`
                        : `Monitored context (${steadyItems.length})`}
                    </div>
                    <div className="cp-v7-list">
                      {steadyItems.map(renderContextItem)}
                    </div>
                  </section>
                ) : null}
              </>
            )}

            {activeTab === 'topology' && (
              <section className="cp-v7-section" aria-label="Connected context topology">
                <div className="cp-v7-kicker">Connected work &amp; specification graph</div>
                {liveAnchor ? (
                  <ConnectedTopologySvg
                    report={activeReport}
                    issueKey={issueKey || activeReport.scope?.anchorKey}
                    onOpenIssue={sandboxStep ? undefined : handleOpenIssue}
                    onOpenConfluence={sandboxStep ? undefined : handleOpenConfluence}
                  />
                ) : (
                  <div className="cp-v7-item-sub">
                    Live topology cannot be rendered when anchor context is unavailable.
                  </div>
                )}
              </section>
            )}

            {activeTab === 'handoff' && (
              <section className="cp-v7-proof-stack" aria-label="Cryptographic proof and agent handoff">
                {activeReport.merkle && (
                  <div className="cp-v7-section">
                    <div className="cp-v7-header">
                      <span className="cp-v7-kicker">SHA-256 Merkle Proof</span>
                      {activeReport.merkle.receiptId && (
                        <span className="cp-receipt-pill">{activeReport.merkle.receiptId}</span>
                      )}
                    </div>
                    <MerkleTreeDiagram report={activeReport} />
                    <div className="cp-hash">
                      Baseline Root: {activeReport.merkle.baselineRoot || '(No baseline captured yet)'}
                    </div>
                    <div className="cp-hash">
                      Live Verified Root: {activeReport.merkle.currentRoot || '—'} ({activeReport.merkle.leafCount} leaves)
                    </div>
                    {activeReport.artifacts?.prReceipt && (
                      <div
                        className={
                          merkleCheckResult
                            ? !merkleCheckResult.ok
                              ? 'cp-v9-verify-bar cp-v9-verify-fail'
                              : merkleCheckResult.gateFresh
                              ? 'cp-v9-verify-bar cp-v9-verify-ok'
                              : 'cp-v9-verify-bar cp-v9-verify-warn'
                            : 'cp-v9-verify-bar'
                        }
                      >
                        <span>
                          {merkleCheckResult
                            ? merkleCheckResult.detail
                            : 'Test deterministic FIPS 180-4 SHA-256 Merkle verification directly in browser:'}
                        </span>
                        <div className="cp-actions">
                          <button
                            type="button"
                            className="cp-btn"
                            onClick={() =>
                              setMerkleCheckResult(
                                verifyReceiptInBrowser(activeReport.artifacts.prReceipt, {
                                  simulateTamper: false,
                                })
                              )
                            }
                          >
                            Verify Merkle proof
                          </button>
                          <button
                            type="button"
                            className="cp-btn"
                            onClick={() =>
                              setMerkleCheckResult(
                                verifyReceiptInBrowser(activeReport.artifacts.prReceipt, {
                                  simulateTamper: true,
                                })
                              )
                            }
                          >
                            Simulate 1-byte tamper
                          </button>
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {activeReport.artifacts?.recoveryDeltaBrief && (
                  <div className="cp-v7-proof-block">
                    <div className="cp-v7-header">
                      <span className="cp-v7-item-title">Incremental Recovery Delta Brief</span>
                      <button
                        type="button"
                        className="cp-btn cp-btn-delta"
                        onClick={() =>
                          handleCopyText(
                            'Agent Recovery Delta Brief',
                            activeReport.artifacts.recoveryDeltaBrief
                          )
                        }
                      >
                        Copy Recovery Delta
                      </button>
                    </div>
                    <pre className="cp-preview">{activeReport.artifacts.recoveryDeltaBrief}</pre>
                  </div>
                )}

                <div className="cp-v7-proof-block">
                  <div className="cp-v7-header">
                    <span className="cp-v7-item-title">Coding Agent Handoff Contract</span>
                    <button
                      type="button"
                      className="cp-btn cp-btn-primary"
                      disabled={Boolean(sandboxStep) || !activeReport.artifacts?.handoffPrompt}
                      onClick={() =>
                        handleCopyText('Agent Handoff Contract', activeReport.artifacts?.handoffPrompt)
                      }
                    >
                      Copy Agent Handoff Prompt
                    </button>
                  </div>
                  <pre className="cp-preview">
                    {activeReport.artifacts?.handoffPrompt || 'Capture a checkpoint first to generate a bound handoff contract.'}
                  </pre>
                </div>

                <div className="cp-v7-proof-block">
                  <div className="cp-v7-header">
                    <span className="cp-v7-item-title">Pull Request &amp; CI Receipt (`ccp-receipt-v3`)</span>
                    <button
                      type="button"
                      className="cp-btn"
                      disabled={Boolean(sandboxStep) || !activeReport.artifacts?.prReceipt}
                      onClick={() =>
                        handleCopyText('PR Verification Receipt', activeReport.artifacts?.prReceipt)
                      }
                    >
                      Copy PR Receipt
                    </button>
                  </div>
                  <pre className="cp-preview">
                    {activeReport.artifacts?.prReceipt || 'Verification receipt unavailable.'}
                  </pre>
                </div>

                {sandboxStep ? <p>Sample only. Live CI rejects this synthetic receipt.</p> : <>
                <p>Offline checks verify unsigned data consistency. Use verify-handoff-receipt to check the live baseline.</p>
                <div className="cp-v7-proof-block">
                  <div className="cp-v7-header">
                    <span className="cp-v7-item-title">Forge MCP &amp; offline checks</span>
                    <button
                      type="button"
                      className="cp-btn"
                      onClick={() =>
                        handleCopyText(
                          'MCP & CI Quick-Start',
                          mcpSetup(issueKey || activeReport.scope?.anchorKey)
                        )
                      }
                    >
                      Copy CLI Commands
                    </button>
                  </div>
                  <p>External MCP is off by default. In Atlassian Administration, open Apps → Sites → your site → Connected apps → Context Checkpoint → Details → Tools. Ask an admin to enable only the tools needed. Select the installed site during OAuth.</p>
                  <pre className="cp-preview">{mcpSetup(issueKey || activeReport.scope?.anchorKey)}</pre>
                </div></>}

                <details className="cp-v7-disclosure">
                  <summary>
                    ▸ Activity log ({activeReport.auditLog?.length || 0} events)
                  </summary>
                  {!activeReport.auditLog || activeReport.auditLog.length === 0 ? (
                    <div className="cp-v7-item-sub">
                      No verification events recorded in slot &ldquo;{selectedSlot}&rdquo; yet.
                    </div>
                  ) : (
                    <div className="cp-v7-list">
                      {activeReport.auditLog.map((ev, idx) => (
                        <div className="cp-v7-item" key={`aud-${idx}-${ev.at}`}>
                          <div className="cp-v7-item-body">
                            <div className="cp-v7-item-title">
                              <span className="cp-key-pill">{ev.source || 'UI'}</span>
                              <span>{ev.event}</span>
                            </div>
                            <div className="cp-v7-item-sub">
                              {formatTimestamp(ev.at)}
                              {ev.driftCount > 0 ? ` · ${ev.driftCount} drifted` : ''}
                              {ev.merkleShort ? ` · ${ev.merkleShort}` : ''}
                            </div>
                          </div>
                          <span
                            className={
                              STATUS_META[ev.status]?.lozengeClass || 'cp-lozenge cp-lozenge-none'
                            }
                          >
                            {ev.status}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </details>
              </section>
            )}

            <footer className="cp-v7-footer-bar">
              <span>Zero raw prose stored · Checked live under your Jira permissions</span>
              <div className="cp-v7-footer-actions">
                <button
                  type="button"
                  className="cp-v7-btn-ghost"
                  onClick={() => setSandboxStep((cur) => (cur ? null : 'drifted'))}
                >
                  {sandboxStep ? 'Exit tour' : 'Interactive tour'}
                </button>
                {!sandboxStep && activeReport.status !== 'NO_CHECKPOINT' && (
                  <>
                    {activeReport.status === 'REVIEW_REQUIRED' && (
                      <button
                        type="button"
                        className="cp-v7-btn-ghost"
                        disabled={isBusy}
                        onClick={() => loadStatus('recheck', selectedSlot, true)}
                      >
                        Re-check
                      </button>
                    )}
                    <button
                      type="button"
                      className="cp-v7-btn-ghost"
                      onClick={() => setShowHashes((v) => !v)}
                    >
                      {showHashes ? 'Hide hashes' : 'Hashes'}
                    </button>
                    {allowDeletePrompt && (
                      <button
                        type="button"
                        className="cp-v7-btn-ghost"
                        disabled={isBusy}
                        onClick={() => setConfirmMode(confirmMode === 'delete' ? null : 'delete')}
                      >
                        Delete
                      </button>
                    )}
                  </>
                )}
              </div>
            </footer>
          </>
        )
      )}
    </div>
  );
}


function mcpSetup(key) {
  const issue = typeof key === 'string' && /^[A-Z][A-Z0-9_]*-[1-9][0-9]*$/.test(key) ? key : 'PROJ-123';
  return [
    '# Add the production app in Claude Code. Open /mcp to complete OAuth.',
    'claude mcp add --transport http context-checkpoint https://mcp.atlassian.com/forge/66607ee2-c51e-4fe6-8624-8173eb44f9ef',
    '',
    '# Optional local consistency check from the repository root',
    `node cli/verify-receipt.mjs --file pr-body.md --issue ${issue} --max-age-minutes 120`
  ].join('\n');
}
