import React, { useState, useMemo, useRef } from 'react';
import { createRoot } from 'react-dom/client';
import App from '../../static/issue-panel/src/App.jsx';
import ProjectApp from '../../static/project-radar/src/ProjectApp.jsx';
import ConfluenceApp from '../../static/confluence-byline/src/ConfluenceApp.jsx';
import {
  sha256HexBrowser,
  computeClaimCommitmentBrowser,
} from '../../static/issue-panel/src/merkleVerifierBrowser.js';

function simpleHex(str) {
  return sha256HexBrowser(str);
}

function buildWorkbenchMerkleEnvelope({ issueKey, slot, status, checkpointAt, checkedAt, leaves, baselineLeaves }) {
  function buildTree(strs) {
    const lf = strs.map((s) => sha256HexBrowser(`leaf:v2|${s}`));
    const levels = [lf];
    let cur = lf;
    while (cur.length > 1) {
      const nxt = [];
      for (let i = 0; i < cur.length; i += 2) {
        const l = cur[i];
        const r = i + 1 < cur.length ? cur[i + 1] : cur[i];
        nxt.push(sha256HexBrowser(`node:v2|${l}|${r}`));
      }
      levels.push(nxt);
      cur = nxt;
    }
    const proofs = lf.map((_, leafIdx) => {
      const pf = [];
      let idx = leafIdx;
      for (let lvl = 0; lvl < levels.length - 1; lvl++) {
        const layer = levels[lvl];
        const isRight = idx % 2 === 1;
        const sib = isRight ? idx - 1 : idx + 1 < layer.length ? idx + 1 : idx;
        pf.push({ position: isRight ? 'left' : 'right', hash: layer[sib] });
        idx = Math.floor(idx / 2);
      }
      return pf;
    });
    return { root: cur[0], proofs };
  }
  const curTree = buildTree(leaves);
  const baseTree = buildTree(baselineLeaves || leaves);
  const receiptId = `CCP-V3-${curTree.root.slice(0, 12).toUpperCase()}`;
  const envelope = {
    schema: 'ccp-receipt-v3',
    issueKey,
    slot,
    status,
    receiptId,
    checkpointAt,
    checkedAt,
    baselineMerkleRoot: baseTree.root,
    liveMerkleRoot: curTree.root,
    claimCommitment: computeClaimCommitmentBrowser({
      issueKey,
      slot,
      status,
      checkpointAt,
      checkedAt,
      baselineMerkleRoot: baseTree.root,
      liveMerkleRoot: curTree.root,
      leaves,
    }),
    leaves,
    proofs: curTree.proofs,
  };
  return {
    receiptId,
    baselineRoot: baseTree.root,
    currentRoot: curTree.root,
    envelopeJson: JSON.stringify(envelope).replace(/--/g, '\\u002d\\u002d'),
  };
}

function initialWorld() {
  return {
    summary: 'Implement batch invoice CSV export worker',
    acSection: 'UTF-8 CSV output, columns: id, issued_at, total_cents; max 10,000 rows.',
    apiSection: 'POST /v1/exports/invoices -> 202 Accepted',
    checklistDone: 1,
    dep1Status: 'Done',
    dep1Readable: true,
    dep3Status: 'To Do',
    confVersion: 3,
    confReadable: true,
    slots: {}, // slotName -> { capturedAt, acSection, dep1Status, confVersion, root, audit: [] }
  };
}

function DemoShell() {
  const params =
    typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : new URLSearchParams();
  const cleanMode = params.get('clean') === '1';
  const initialSurface = params.get('surface') || 'issue';
  const initialDark = params.get('theme') === 'dark';
  const [surface, setSurface] = useState(initialSurface); // 'issue' | 'radar' | 'confluence'
  const [darkMode, setDarkMode] = useState(initialDark);
  const [panelKey, setPanelKey] = useState(1);
  const [lastMcpJson, setLastMcpJson] = useState(null);
  const worldRef = useRef(initialWorld());

  if (typeof document !== 'undefined') {
    document.documentElement.setAttribute('data-color-mode', darkMode ? 'dark' : 'light');
  }

  const toggleTheme = () => {
    const next = !darkMode;
    setDarkMode(next);
    document.documentElement.setAttribute('data-color-mode', next ? 'dark' : 'light');
  };

  const buildReportForSlot = (slotName = 'default') => {
    const w = worldRef.current;
    const nowIso = new Date().toISOString();
    const base = w.slots[slotName] || null;
    const curSumH = simpleHex(w.summary);
    const curDescH = simpleHex(`${w.acSection}|${w.apiSection}|${w.checklistDone}`);
    const curRoot = simpleHex(`${curSumH}|${curDescH}|${w.dep1Status}|${w.confVersion}`);
    const receiptId = `CCP-V3-${curRoot.slice(0, 12).toUpperCase()}`;

    const availableSlots = Object.entries(w.slots).map(([slot, b]) => ({
      slot,
      capturedAt: b.capturedAt,
    }));

    if (!base) {
      return {
        status: 'NO_CHECKPOINT',
        slot: slotName,
        checkedAt: nowIso,
        scope: {
          anchorId: '10002',
          anchorKey: 'CHK-2',
          projectKey: 'CHK',
          adfSectionCount: 2,
          readableBlockingCount: w.dep1Readable ? 2 : 1,
          readableConfluenceCount: w.confReadable ? 1 : 0,
          ignoredNonBlockingCount: 1,
          maxDependencies: 25,
          maxConfluencePages: 25,
          complete: true,
        },
        changes: [],
        reasonCodes: [],
        recommendation:
          'Capture a deterministic baseline before handing this task to a coding agent.',
        merkle: { receiptId, baselineRoot: null, currentRoot: curRoot, leafCount: 4 },
        availableSlots,
        auditLog: [],
        artifacts: {
          handoffPrompt: `# Context Checkpoint — Agent Handoff Contract (CHK-2)\n- Slot: ${slotName}\n- Capture a checkpoint first to lock Merkle root.`,
          prReceipt: `### Context Checkpoint Verification Receipt — \`CHK-2\`\n- Status: UNTRACKED (\`NO_CHECKPOINT\`)`,
          recoveryDeltaBrief: null,
        },
        liveView: makeLiveView(w, null, curSumH, curDescH),
      };
    }

    if (!w.dep1Readable || !w.confReadable) {
      const reasons = [];
      if (!w.dep1Readable) reasons.push('SOURCE_UNAVAILABLE');
      if (!w.confReadable) reasons.push('CONFLUENCE_SOURCE_UNAVAILABLE');
      return {
        status: 'CANNOT_VERIFY',
        slot: slotName,
        checkedAt: nowIso,
        checkpointAt: base.capturedAt,
        scope: {
          anchorId: '10002',
          anchorKey: 'CHK-2',
          projectKey: 'CHK',
          adfSectionCount: 2,
          readableBlockingCount: w.dep1Readable ? 2 : 1,
          readableConfluenceCount: w.confReadable ? 1 : 0,
          ignoredNonBlockingCount: 1,
          maxDependencies: 25,
          maxConfluencePages: 25,
          complete: false,
        },
        changes: [],
        reasonCodes: reasons,
        unavailableNotice: 'Some captured context is unavailable.',
        recommendation:
          'Some captured or current context could not be verified under your permissions. Do not assume context is unchanged.',
        merkle: { receiptId, baselineRoot: base.root, currentRoot: curRoot, leafCount: 3 },
        availableSlots,
        auditLog: base.audit,
        artifacts: {
          handoffPrompt: `# Context Checkpoint — Agent Handoff Contract (CHK-2)\n- Slot: \`${slotName}\`\n- Status: CANNOT_VERIFY (${reasons.join(', ')})`,
          prReceipt: `### Context Checkpoint Verification Receipt — \`CHK-2\`\n| Status | UNVERIFIED (\`CANNOT_VERIFY\`) |\n| Reasons | \`${reasons.join(', ')}\` |`,
          recoveryDeltaBrief: null,
        },
        liveView: makeLiveView(w, base, curSumH, curDescH),
      };
    }

    const changes = [];
    const sectionDiffs = [];
    const facetChanges = [];
    if (base.acSection !== w.acSection) {
      changes.push({
        kind: 'anchor',
        field: 'description',
        sourceKey: 'CHK-2',
        capturedFingerprint: base.descH.slice(0, 12),
        currentFingerprint: curDescH.slice(0, 12),
      });
      sectionDiffs.push({
        changeType: 'section_body_modified',
        ordinal: 0,
        level: 2,
        liveHeading: 'Acceptance Criteria',
        capturedBodyShort: simpleHex(base.acSection).slice(0, 10),
        currentBodyShort: simpleHex(w.acSection).slice(0, 10),
      });
    }
    if (base.checklistDone !== w.checklistDone) {
      if (!changes.some((c) => c.field === 'description')) {
        changes.push({ kind: 'anchor', field: 'description', sourceKey: 'CHK-2' });
      }
      facetChanges.push({
        facet: 'checklist',
        label: `Task checklist modified (${w.checklistDone}/3 done)`,
      });
    }
    if (base.dep1Status !== w.dep1Status) {
      changes.push({ kind: 'dependency', field: 'status', sourceKey: 'CHK-1' });
    }
    if (base.confVersion !== w.confVersion) {
      changes.push({
        kind: 'confluence',
        field: 'version',
        sourceId: '4227350',
        sourceKey: 'Confluence: Invoice Export Architecture PRD',
        detail: `v${base.confVersion} → v${w.confVersion}`,
      });
    }

    const status = changes.length > 0 ? 'REVIEW_REQUIRED' : 'UNCHANGED';
    const recoveryDeltaBrief =
      status === 'REVIEW_REQUIRED'
        ? [
            `# Context Checkpoint — Incremental Recovery Delta (CHK-2)`,
            ``,
            `> **PAUSE MERGE**: Connected context drifted while implementing \`CHK-2\` (slot \`${slotName}\`).`,
            `> Merkle root shifted: \`${base.root.slice(0, 12)}\` -> \`${curRoot.slice(0, 12)}\`. Keep unaffected code intact and reconcile ONLY the deltas below.`,
            ``,
            `## Exact Drifted Context`,
            ...sectionDiffs.map((s) => `- **Jira ADF Section Modified**: \`${s.liveHeading}\` on \`CHK-2\`.`),
            ...(base.dep1Status !== w.dep1Status
              ? [`- **DEPENDENCY · CHK-1**: \`status\` reopened (\`Done\` → \`${w.dep1Status}\`).`]
              : []),
            ...(base.confVersion !== w.confVersion
              ? [`- **CONFLUENCE · #4227350**: \`Invoice Export Architecture PRD\` updated (\`v${base.confVersion} → v${w.confVersion}\`, section \`Webhook Retry Policy\`).`]
              : []),
            ``,
            `## Required Recovery Steps`,
            `1. Re-read live \`CHK-2\` and the drifted sections above.`,
            `2. Patch only impacted code & tests, then call \`check-context-checkpoint\` after baseline refresh to unlock Jira Workflow Gate.`,
          ].join('\n')
        : null;

    return {
      status,
      slot: slotName,
      checkedAt: nowIso,
      checkpointAt: base.capturedAt,
      scope: {
        anchorId: '10002',
        anchorKey: 'CHK-2',
        projectKey: 'CHK',
        adfSectionCount: 2,
        readableBlockingCount: 2,
        readableConfluenceCount: 1,
        ignoredNonBlockingCount: 1,
        maxDependencies: 25,
        maxConfluencePages: 25,
        complete: true,
      },
      changes,
      structuralDiff:
        sectionDiffs.length || facetChanges.length ? { sectionDiffs, facetChanges } : null,
      reasonCodes: [],
      recommendation:
        status === 'REVIEW_REQUIRED'
          ? 'Review the drifted sections, reopened blocker, or updated Confluence spec before continuing or merging.'
          : 'All scoped Jira sections, direct blockers, and linked Confluence specifications match your locked fingerprint.',
      ...(() => {
        const liveLeaves = [
          `anchor:10002:${curSumH}:${curDescH}`,
          `jira-dep:10001:${simpleHex(w.dep1Status)}`,
          `confluence:4227350:${simpleHex(String(w.confVersion))}`,
        ];
        const baseLeaves = [
          `anchor:10002:${simpleHex(w.summary)}:${simpleHex(`${base.acSection}|${w.apiSection}|${base.checklistDone ?? 1}`)}`,
          `jira-dep:10001:${simpleHex(base.dep1Status)}`,
          `confluence:4227350:${simpleHex(String(base.confVersion))}`,
        ];
        const mk = buildWorkbenchMerkleEnvelope({
          issueKey: 'CHK-2',
          slot: slotName,
          status,
          checkpointAt: base.capturedAt,
          checkedAt: nowIso,
          leaves: liveLeaves,
          baselineLeaves: baseLeaves,
        });
        return {
          merkle: {
            receiptId: mk.receiptId,
            baselineRoot: mk.baselineRoot,
            currentRoot: mk.currentRoot,
            leafCount: liveLeaves.length,
          },
          availableSlots,
          auditLog: base.audit,
          artifacts: {
            handoffPrompt: [
              `# Context Checkpoint — Agent Handoff Contract (CHK-2)`,
              `- **Baseline Slot**: \`${slotName}\``,
              `- **Receipt ID**: \`CCP-V3-${mk.baselineRoot.slice(0, 12).toUpperCase()}\``,
              `- **Baseline Merkle Root**: \`${mk.baselineRoot}\``,
              `- **Mandatory Check**: Call \`check-context-checkpoint\` with \`{ "issueKey": "CHK-2", "slot": "${slotName}" }\` before opening PR.`,
            ].join('\n'),
            prReceipt: [
              `### Context Checkpoint Verification Receipt — \`CHK-2\``,
              `| Property | Value |`,
              `|---|---|`,
              `| **Status** | **${status}** |`,
              `| **Slot** | \`${slotName}\` |`,
              `| **Receipt ID** | \`${mk.receiptId}\` |`,
              `| **Baseline Merkle Root** | \`${mk.baselineRoot}\` |`,
              `| **Live Merkle Root** | \`${mk.currentRoot}\` |`,
              ``,
              `<!-- context-checkpoint-receipt-v3: ${mk.envelopeJson} -->`,
            ].join('\n'),
            recoveryDeltaBrief,
          },
        };
      })(),
      liveView: makeLiveView(w, base, curSumH, curDescH),
    };
  };

  function makeLiveView(w, base, curSumH, curDescH) {
    const deps = [];
    if (w.dep1Readable) {
      deps.push({
        id: '10001',
        key: 'CHK-1',
        direction: 'is blocked by',
        summary: 'Finalize invoice ledger DB schema',
        statusName: w.dep1Status,
        descriptionPreview: 'Columns: id (uuid), issued_at (timestamptz), total_cents (bigint)',
        isNewSinceCheckpoint: false,
        changedFields: base && base.dep1Status !== w.dep1Status ? ['status'] : [],
      });
    }
    deps.push({
      id: '10003',
      key: 'CHK-3',
      direction: 'blocks',
      summary: 'Downstream finance reconciliation consumer',
      statusName: w.dep3Status,
      descriptionPreview: 'Consumes nightly invoice CSV batch.',
      isNewSinceCheckpoint: false,
      changedFields: [],
    });

    const conf = w.confReadable
      ? [
          {
            id: '4227350',
            title: 'Invoice Export Architecture PRD',
            versionNumber: w.confVersion,
            capturedVersionNumber: base ? base.confVersion : null,
            status: 'current',
            webui: '/wiki/spaces/ENGS/pages/4227350',
            isNewSinceCheckpoint: false,
            changedBadges:
              base && base.confVersion !== w.confVersion
                ? [`v${base.confVersion} → v${w.confVersion}`]
                : [],
            structuralDiff:
              base && base.confVersion !== w.confVersion
                ? {
                    facetChanges: [],
                    sectionDiffs: [
                      { changeType: 'section_body_modified', liveHeading: 'Webhook Retry Policy' },
                    ],
                  }
                : null,
          },
        ]
      : [];

    return {
      anchor: {
        id: '10002',
        key: 'CHK-2',
        projectKey: 'CHK',
        summary: w.summary,
        statusName: 'In Progress',
        descriptionPreview: `## Acceptance Criteria\n${w.acSection}\n\n## API Contract\n${w.apiSection}`,
        adfSections: [
          { ordinal: 0, level: 2, headingText: 'Acceptance Criteria', blockCount: 2 },
          { ordinal: 1, level: 2, headingText: 'API Contract', blockCount: 1 },
        ],
        summaryChanged: false,
        descriptionChanged: Boolean(
          base && (base.acSection !== w.acSection || base.checklistDone !== w.checklistDone)
        ),
        dependencySetChanged: false,
        confluenceSetChanged: false,
        capturedSummaryFingerprint: base ? base.sumH.slice(0, 12) : null,
        currentSummaryFingerprint: curSumH.slice(0, 12),
        capturedDescriptionFingerprint: base ? base.descH.slice(0, 12) : null,
        currentDescriptionFingerprint: curDescH.slice(0, 12),
      },
      dependencies: deps,
      confluencePages: conf,
    };
  }

  const mockBridge = useMemo(
    () => ({
      view: { theme: { enable: async () => {} } },
      router: {
        open: async (url) =>
          alert(`Forge router.open(${typeof url === 'object' ? JSON.stringify(url) : `"${url}"`})`),
      },
      invoke: async (method, payload = {}) => {
        const w = worldRef.current;
        const slot = payload.slot || 'default';

        if (method === 'getStatus' || method === 'recheck') {
          const rep = buildReportForSlot(slot);
          if (method === 'recheck' && w.slots[slot]) {
            w.slots[slot].audit.unshift({
              at: rep.checkedAt,
              source: 'UI',
              event: 'CHECK',
              status: rep.status,
              driftCount: rep.changes.length,
            });
          }
          setLastMcpJson({
            tool: 'check-context-checkpoint',
            deterministic: true,
            readOnly: true,
            issueKey: 'CHK-2',
            slot,
            status: rep.status,
            receiptId: rep.merkle?.receiptId,
            changes: rep.changes,
            structuralDiff: rep.structuralDiff,
            reasonCodes: rep.reasonCodes,
          });
          return { ok: true, issueKey: 'CHK-2', report: buildReportForSlot(slot) };
        }

        if (method === 'captureCheckpoint') {
          if (w.slots[slot] && payload.confirmReplace !== true) {
            return { ok: false, errorCode: 'CONFIRM_REPLACE_REQUIRED' };
          }
          if (!w.dep1Readable || !w.confReadable) {
            return { ok: false, errorCode: 'SOURCE_UNAVAILABLE', report: buildReportForSlot(slot) };
          }
          const sumH = simpleHex(w.summary);
          const descH = simpleHex(`${w.acSection}|${w.apiSection}|${w.checklistDone}`);
          const root = simpleHex(`${sumH}|${descH}|${w.dep1Status}|${w.confVersion}`);
          const nowIso = new Date().toISOString();
          const prevAudit = w.slots[slot]?.audit || [];
          w.slots[slot] = {
            capturedAt: nowIso,
            sumH,
            descH,
            acSection: w.acSection,
            checklistDone: w.checklistDone,
            dep1Status: w.dep1Status,
            confVersion: w.confVersion,
            root,
            audit: [
              {
                at: nowIso,
                source: 'UI',
                event: prevAudit.length ? 'REPLACE' : 'CAPTURE',
                status: 'UNCHANGED',
                driftCount: 0,
                merkleShort: root.slice(0, 12),
              },
              ...prevAudit,
            ],
          };
          const rep = buildReportForSlot(slot);
          setLastMcpJson({
            tool: 'capture-context-checkpoint',
            deterministic: true,
            ok: true,
            issueKey: 'CHK-2',
            slot,
            status: rep.status,
            receiptId: rep.merkle?.receiptId,
          });
          return { ok: true, issueKey: 'CHK-2', report: rep };
        }

        if (method === 'deleteCheckpoint') {
          delete w.slots[slot];
          return { ok: true, issueKey: 'CHK-2', report: buildReportForSlot(slot) };
        }

        if (method === 'sweepProject') {
          const activeSlotNames = Object.keys(w.slots);
          const primaryItems = (activeSlotNames.length ? activeSlotNames : ['default'])
            .filter((s) => Boolean(w.slots[s]))
            .map((s) => {
              const r = buildReportForSlot(s);
              return {
                issueKey: 'CHK-2',
                summary: w.summary,
                statusName: 'In Progress',
                slot: s,
                capturedAt: r.checkpointAt,
                checkedAt: r.checkedAt,
                status: r.status,
                driftCount: r.changes.length,
                blockingCount: r.scope.readableBlockingCount,
                confluenceCount: r.scope.readableConfluenceCount,
                changes: r.changes,
                structuralSectionChanges:
                  r.structuralDiff?.sectionDiffs?.map((d) => d.liveHeading) || [],
                reasonCodes: r.reasonCodes,
                receiptId: r.merkle?.receiptId,
              };
            });

          // Include two realistic companion synthetic project tasks so the Radar showcases multi-issue triage
          const syntheticPeers = [
            {
              issueKey: 'CHK-7',
              summary: 'Webhook retry idempotency middleware',
              statusName: 'In Progress',
              slot: 'coding-agent',
              capturedAt: '2026-12-14T01:15:00.000Z',
              checkedAt: new Date().toISOString(),
              status: 'UNCHANGED',
              driftCount: 0,
              blockingCount: 1,
              confluenceCount: 1,
              changes: [],
              structuralSectionChanges: [],
              reasonCodes: [],
              receiptId: 'CCP-V3-89AB4412F09C',
            },
            {
              issueKey: 'CHK-12',
              summary: 'Multi-tenant RBAC export policy',
              statusName: 'In Review',
              slot: 'pre-pr',
              capturedAt: '2026-12-13T21:00:00.000Z',
              checkedAt: new Date().toISOString(),
              status: 'CANNOT_VERIFY',
              driftCount: 0,
              blockingCount: 2,
              confluenceCount: 1,
              changes: [],
              structuralSectionChanges: [],
              reasonCodes: ['SOURCE_UNAVAILABLE'],
              receiptId: 'CCP-V3-3E19D04CC120',
            },
          ];

          const all = [...primaryItems, ...syntheticPeers];
          const unchangedCount = all.filter((i) => i.status === 'UNCHANGED').length;
          const reviewRequiredCount = all.filter((i) => i.status === 'REVIEW_REQUIRED').length;
          const cannotVerifyCount = all.filter((i) => i.status === 'CANNOT_VERIFY').length;
          const summary = {
            projectKey: 'CHK',
            sweptAt: new Date().toISOString(),
            totalTracked: all.length,
            unchangedCount,
            reviewRequiredCount,
            cannotVerifyCount,
            freshnessRatePercent: Math.round((unchangedCount / all.length) * 100),
          };
          setLastMcpJson({
            tool: 'list-project-checkpoints',
            deterministic: true,
            readOnly: true,
            summary,
          });
          return {
            ok: true,
            summary,
            items: all,
            markdownReport: `## Context Drift Radar — Project \`CHK\`\n- Total: ${all.length} · Fresh: ${unchangedCount} · Drifted: ${reviewRequiredCount} · Cannot Verify: ${cannotVerifyCount}`,
          };
        }

        if (method === 'getPageImpact') {
          const activeSlotNames = Object.keys(w.slots);
          const items = activeSlotNames.map((s) => {
            const rep = buildReportForSlot(s);
            const base = w.slots[s];
            const driftedSections =
              base.confVersion !== w.confVersion ? ['Webhook Retry Policy'] : [];
            return {
              anchorId: '10002',
              issueKey: 'CHK-2',
              summary: w.summary,
              statusName: 'In Progress',
              slot: s,
              status: rep.status,
              capturedAt: base.capturedAt,
              capturedVersionNumber: base.confVersion,
              liveVersionNumber: w.confVersion,
              pageTitle: 'Invoice Export Architecture PRD',
              driftedSections,
              workflowGateBlocked: rep.status !== 'UNCHANGED',
              receiptId: rep.merkle?.receiptId,
              reasonCodes: rep.reasonCodes,
            };
          });
          const freshCount = items.filter((i) => i.status === 'UNCHANGED').length;
          const driftedCount = items.filter((i) => i.status === 'REVIEW_REQUIRED').length;
          const cannotVerifyCount = items.filter((i) => i.status === 'CANNOT_VERIFY').length;
          return {
            ok: true,
            checkedAt: new Date().toISOString(),
            pageId: '4227350',
            summary: {
              activeLocksCount: items.length,
              freshCount,
              driftedCount,
              cannotVerifyCount,
              workflowGatesBlockedCount: items.filter((i) => i.workflowGateBlocked).length,
            },
            items,
          };
        }

        return { ok: false };
      },
    }),
    []
  );

  const triggerWorldMutation = (mutator) => {
    mutator(worldRef.current);
    setPanelKey((k) => k + 1);
  };

  if (typeof window !== 'undefined') {
    window.__cpDemo = {
      setSurface,
      setDarkMode: (next) => {
        setDarkMode(Boolean(next));
        document.documentElement.setAttribute('data-color-mode', next ? 'dark' : 'light');
      },
      mutateAdf: () =>
        triggerWorldMutation((w) => {
          w.acSection =
            'UTF-8 CSV + Parquet output, columns: id, issued_at, tax_id, total_cents; max 50,000 rows.';
          w.checklistDone = 2;
        }),
      mutateBlocker: () =>
        triggerWorldMutation((w) => {
          w.dep1Status = 'In Progress';
        }),
      mutateConfluence: () =>
        triggerWorldMutation((w) => {
          w.confVersion += 1;
        }),
      revokeDep: () =>
        triggerWorldMutation((w) => {
          w.dep1Readable = false;
        }),
      mutateAllSilent: () => {
        const w = worldRef.current;
        w.acSection =
          'UTF-8 CSV + Parquet output, columns: id, issued_at, tax_id, total_cents; max 50,000 rows.';
        w.checklistDone = 2;
        w.dep1Status = 'In Progress';
        w.confVersion += 1;
      },
      resetWorld: () => {
        worldRef.current = initialWorld();
        setPanelKey((k) => k + 1);
      },
    };
  }

  return (
    <div className="cp-v7-radar">
      {!cleanMode && (
      <div className="cp-confirm-box">
        <div className="cp-v7-header">
          <strong>
            INTERACTIVE 8-MODULE WORKBENCH (Jira Cockpit + Project Drift Radar + Confluence Spec Lock)
          </strong>
          <div className="cp-actions">
            <button
              type="button"
              className={surface === 'issue' ? 'cp-btn cp-btn-primary' : 'cp-btn'}
              onClick={() => setSurface('issue')}
            >
              1. Jira Issue Cockpit
            </button>
            <button
              type="button"
              className={surface === 'radar' ? 'cp-btn cp-btn-primary' : 'cp-btn'}
              onClick={() => setSurface('radar')}
            >
              2. Project Drift Radar
            </button>
            <button
              type="button"
              className={surface === 'confluence' ? 'cp-btn cp-btn-primary' : 'cp-btn'}
              onClick={() => setSurface('confluence')}
            >
              3. Confluence Spec Lock Byline
            </button>
            <button type="button" className="cp-btn" onClick={toggleTheme}>
              {darkMode ? 'Switch to Light Theme' : 'Switch to Dark Theme'}
            </button>
          </div>
        </div>

        <div className="cp-actions">
          <span className="cp-row-meta">Simulate live team drift events after capturing a checkpoint:</span>
          <button
            type="button"
            className="cp-btn"
            onClick={() =>
              triggerWorldMutation((w) => {
                w.acSection =
                  'UTF-8 CSV + Parquet output, columns: id, issued_at, tax_id, total_cents; max 50,000 rows.';
                w.checklistDone = 2;
              })
            }
          >
            Edit ADF &ldquo;Acceptance Criteria&rdquo; + Checklist
          </button>
          <button
            type="button"
            className="cp-btn"
            onClick={() =>
              triggerWorldMutation((w) => {
                w.dep1Status = 'In Progress';
              })
            }
          >
            Reopen Blocker CHK-1 (Done → In Progress)
          </button>
          <button
            type="button"
            className="cp-btn"
            onClick={() =>
              triggerWorldMutation((w) => {
                w.confVersion += 1;
              })
            }
          >
            Bump Confluence Spec Version (v{worldRef.current.confVersion} → v{worldRef.current.confVersion + 1})
          </button>
          <button
            type="button"
            className="cp-btn cp-btn-danger"
            onClick={() =>
              triggerWorldMutation((w) => {
                w.dep1Readable = false;
              })
            }
          >
            Revoke CHK-1 Permission (403)
          </button>
          <button
            type="button"
            className="cp-btn"
            onClick={() => {
              worldRef.current = initialWorld();
              setPanelKey((k) => k + 1);
            }}
          >
            Reset World
          </button>
        </div>
      </div>
      )}

      <div className="cp-v7-section">
        {surface === 'issue' ? (
          <App key={`issue-${panelKey}`} bridge={mockBridge} />
        ) : surface === 'radar' ? (
          <ProjectApp key={`radar-${panelKey}`} bridge={mockBridge} />
        ) : (
          <ConfluenceApp key={`conf-${panelKey}`} bridge={mockBridge} />
        )}
      </div>

      {!cleanMode && lastMcpJson && (
        <section className="cp-v7-section">
          <div className="cp-v7-kicker">
            <span>Equivalent 5-Tool Rovo MCP / Context Sentinel Agent Output</span>
          </div>
          <div>
            <pre className="cp-preview">{JSON.stringify(lastMcpJson, null, 2)}</pre>
          </div>
        </section>
      )}
    </div>
  );
}

const rootEl = document.getElementById('demo-root');
if (rootEl) {
  createRoot(rootEl).render(<DemoShell />);
}
