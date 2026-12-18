// Synthetic, explicitly badged 30-second Judge Interactive Walkthrough fixtures.
// Allows a Codegeist judge testing on a brand-new, empty Jira developer site (with zero linked
// Confluence pages or blocking issues) to interactively test the full cross-product lifecycle:
//   Step 1 (`locked`)  : Fresh SHA-256 Merkle baseline across Jira + Blocker + Confluence PRD v3
//   Step 2 (`drifted`) : Mid-sprint Confluence v3 -> v4 AST edit + reopened blocker -> Gate Blocked + Recovery Delta
//   Step 3 (`revoked`) : 403 permission revocation -> Fail-Closed `CANNOT_VERIFY` with zero metadata leakage
// Zero Jira/Confluence writes are performed. Real cryptographic SHA-256 Merkle envelopes are computed.
import { computeClaimCommitmentBrowser, sha256HexBrowser } from './merkleVerifierBrowser.js';

function buildRealBrowserEnvelope({ issueKey, slot, status, checkpointAt, checkedAt, leaves, baselineLeaves }) {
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
    leafCount: leaves.length,
    prReceipt: [
      `### Context Checkpoint Verification Receipt — \`${issueKey}\` (Synthetic Sandbox)`,
      ``,
      `| Property | Value |`,
      `|---|---|`,
      `| **Verification Status** | \`${status}\` |`,
      `| **Baseline Slot** | \`${slot}\` |`,
      `| **Receipt ID** | \`${receiptId}\` |`,
      `| **Baseline Merkle Root** | \`${baseTree.root}\` |`,
      `| **Live Verified Merkle Root** | \`${curTree.root}\` |`,
      ``,
      `_Verify offline in CI: \`node cli/verify-receipt.mjs --file pr-body.md --issue ${issueKey}\`_`,
      `<!-- context-checkpoint-receipt-v3: ${JSON.stringify(envelope).replace(/--/g, '\\u002d\\u002d')} -->`,
    ].join('\n'),
  };
}

export function buildJudgeSandboxReport(step = 'drifted', hostIssueKey = 'CHK-2') {
  const anchorKey = hostIssueKey || 'CHK-2';
  const baseLeaves = [
    `anchor:20002:${sha256HexBrowser('s1')}:${sha256HexBrowser('d1')}:${sha256HexBrowser('dep1')}:none:none:${sha256HexBrowser('conf1')}`,
    `jira-dep:20001:${sha256HexBrowser('bs1')}:${sha256HexBrowser('bd1')}:${sha256HexBrowser('Done')}`,
    `confluence:4227350:${sha256HexBrowser('prd')}:${sha256HexBrowser('v3')}:${sha256HexBrowser('current')}:${sha256HexBrowser('b3')}`,
  ];
  const driftedLeaves = [
    `anchor:20002:${sha256HexBrowser('s1')}:${sha256HexBrowser('d2')}:${sha256HexBrowser('dep1')}:none:none:${sha256HexBrowser('conf1')}`,
    `jira-dep:20001:${sha256HexBrowser('bs1')}:${sha256HexBrowser('bd1')}:${sha256HexBrowser('In Progress')}`,
    `confluence:4227350:${sha256HexBrowser('prd')}:${sha256HexBrowser('v4')}:${sha256HexBrowser('current')}:${sha256HexBrowser('b4')}`,
  ];

  const nowTs = Date.now();
  const t0 = new Date(nowTs - 18 * 60_000).toISOString();
  const t1 = new Date(nowTs).toISOString();

  if (step === 'revoked') {
    return {
      isSyntheticSandbox: true,
      sandboxStep: 'revoked',
      status: 'CANNOT_VERIFY',
      slot: 'coding-agent',
      checkpointAt: t0,
      checkedAt: t1,
      changes: [],
      reasonCodes: ['CONFLUENCE_SOURCE_UNAVAILABLE'],
      recommendation:
        'Fail-closed hold: a previously pinned Confluence or Jira dependency returned 403/404 under your permissions. Never treated as unchanged.',
      unavailableNotice: 'Some captured context is unavailable.',
      merkle: null,
      liveView: null,
      availableSlots: [{ slot: 'coding-agent', capturedAt: t0 }],
      auditLog: [
        {
          at: t1,
          source: 'SANDBOX',
          event: 'CHECK_FAIL_CLOSED',
          status: 'CANNOT_VERIFY',
          driftCount: 0,
        },
      ],
    };
  }

  if (step === 'locked') {
    const mk = buildRealBrowserEnvelope({
      issueKey: anchorKey,
      slot: 'coding-agent',
      status: 'UNCHANGED',
      checkpointAt: t0,
      checkedAt: t0,
      leaves: baseLeaves,
      baselineLeaves: baseLeaves,
    });
    return {
      isSyntheticSandbox: true,
      sandboxStep: 'locked',
      status: 'UNCHANGED',
      slot: 'coding-agent',
      checkpointAt: t0,
      checkedAt: t0,
      scope: {
        anchorId: '20002',
        anchorKey,
        projectKey: 'CHK',
        adfSectionCount: 2,
        readableBlockingCount: 1,
        readableConfluenceCount: 1,
        complete: true,
      },
      changes: [],
      structuralDiff: null,
      confluenceDiffs: null,
      reasonCodes: [],
      recommendation:
        'All pinned Jira ADF sections, blocking dependencies, and Confluence PRD v3 sections match your SHA-256 baseline.',
      merkle: {
        receiptId: mk.receiptId,
        baselineRoot: mk.baselineRoot,
        currentRoot: mk.currentRoot,
        leafCount: mk.leafCount,
      },
      artifacts: {
        handoffPrompt: `# Context Checkpoint — Agent Handoff Contract (${anchorKey})\n- Baseline Slot: \`coding-agent\`\n- Receipt: \`${mk.receiptId}\`\n- Baseline Merkle Root: \`${mk.baselineRoot}\`\n- Guardrail: Run \`check-context-checkpoint\` via Atlassian MCP before opening a PR.`,
        prReceipt: mk.prReceipt,
        recoveryDeltaBrief: null,
      },
      availableSlots: [{ slot: 'coding-agent', capturedAt: t0 }],
      auditLog: [
        {
          at: t0,
          source: 'SANDBOX',
          event: 'CAPTURE',
          status: 'UNCHANGED',
          driftCount: 0,
          merkleShort: mk.currentRoot.slice(0, 12),
        },
      ],
      liveView: {
        anchor: {
          id: '20002',
          key: anchorKey,
          projectKey: 'CHK',
          summary: 'Implement async CSV invoice export worker',
          statusName: 'In Progress',
          adfSections: [
            { ordinal: 0, headingText: 'Acceptance Criteria', level: 2, blockCount: 3 },
            { ordinal: 1, headingText: 'Webhook Payload Contract', level: 2, blockCount: 2 },
          ],
          summaryChanged: false,
          descriptionChanged: false,
          capturedDescriptionFingerprint: mk.baselineRoot.slice(0, 12),
          currentDescriptionFingerprint: mk.currentRoot.slice(0, 12),
        },
        parent: null,
        subtasks: [],
        dependencies: [
          {
            id: '20001',
            key: 'CHK-1',
            direction: 'is blocked by',
            summary: 'Provision signed S3 invoice export bucket',
            statusName: 'Done',
            isNewSinceCheckpoint: false,
            changedFields: [],
          },
        ],
        confluencePages: [
          {
            id: '4227350',
            title: 'Invoice Export Architecture PRD',
            versionNumber: 3,
            capturedVersionNumber: 3,
            status: 'current',
            webui: '/spaces/CHK/pages/4227350',
            adfSectionCount: 3,
            isNewSinceCheckpoint: false,
            changedBadges: [],
          },
        ],
      },
    };
  }

  // Default step === 'drifted'
  const mk = buildRealBrowserEnvelope({
    issueKey: anchorKey,
    slot: 'coding-agent',
    status: 'REVIEW_REQUIRED',
    checkpointAt: t0,
    checkedAt: t1,
    leaves: driftedLeaves,
    baselineLeaves: baseLeaves,
  });
  return {
    isSyntheticSandbox: true,
    sandboxStep: 'drifted',
    status: 'REVIEW_REQUIRED',
    slot: 'coding-agent',
    checkpointAt: t0,
    checkedAt: t1,
    liveEventPulse: {
      active: true,
      postBaselineEventsCount: 2,
      touchedSourcesCount: 2,
      latestEventAt: t1,
      confluenceTriggered: true,
      jiraTriggered: true,
    },
    scope: {
      anchorId: '20002',
      anchorKey,
      projectKey: 'CHK',
      adfSectionCount: 2,
      readableBlockingCount: 1,
      readableConfluenceCount: 1,
      complete: true,
    },
    changes: [
      { kind: 'anchor', field: 'description', sourceKey: anchorKey },
      { kind: 'dependency', field: 'status', sourceKey: 'CHK-1' },
      {
        kind: 'confluence',
        field: 'version',
        sourceKey: 'Confluence: Invoice Export Architecture PRD',
        detail: 'v3 → v4 · Section "Webhook Retry & Timeout SLA"',
      },
    ],
    structuralDiff: {
      facetChanges: [{ label: 'Acceptance checklist modified (2 → 3 items)' }],
      sectionDiffs: [{ changeType: 'section_modified', liveHeading: 'Acceptance Criteria' }],
    },
    reasonCodes: [],
    recommendation:
      'Upstream Confluence PRD moved v3 → v4 and blocker CHK-1 reopened. Copy Recovery Delta to realign your coding agent before merging.',
    merkle: {
      receiptId: mk.receiptId,
      baselineRoot: mk.baselineRoot,
      currentRoot: mk.currentRoot,
      leafCount: mk.leafCount,
    },
    artifacts: {
      handoffPrompt: `# Context Checkpoint — Agent Handoff Contract (${anchorKey})\n- Baseline Root: \`${mk.baselineRoot}\``,
      prReceipt: mk.prReceipt,
      recoveryDeltaBrief: [
        `# Context Checkpoint — Incremental Agent Recovery Delta (${anchorKey} · coding-agent)`,
        `- Merkle Shift: \`${mk.baselineRoot.slice(0, 12)}\` → \`${mk.currentRoot.slice(0, 12)}\` (Workflow & CI Gates PAUSED)`,
        ``,
        `## Exact Upstream Mutations Requiring Code Re-Alignment`,
        `1. **Confluence PRD (\`Invoice Export Architecture PRD\`, v3 → v4)**: Section \`"Webhook Retry & Timeout SLA"\` updated.`,
        `2. **Blocking Dependency (\`CHK-1\`)**: Status regressed \`Done → In Progress\` — verify S3 KMS bucket readiness.`,
        `3. **Jira Task (\`${anchorKey}\`)**: Section \`"Acceptance Criteria"\` checklist expanded (2 → 3 items).`,
        ``,
        `## Mandatory Agent Action`,
        `Patch only affected modules, present diff for human review, then run \`capture-context-checkpoint\` with \`confirmReplace: true\`.`,
      ].join('\n'),
    },
    availableSlots: [{ slot: 'coding-agent', capturedAt: t0 }],
    auditLog: [
      {
        at: t1,
        source: 'EVENT+UI',
        event: 'AUTO_DRIFT_DETECTED',
        status: 'REVIEW_REQUIRED',
        driftCount: 3,
        merkleShort: mk.currentRoot.slice(0, 12),
      },
      {
        at: t0,
        source: 'SANDBOX',
        event: 'CAPTURE',
        status: 'UNCHANGED',
        driftCount: 0,
        merkleShort: mk.baselineRoot.slice(0, 12),
      },
    ],
    liveView: {
      anchor: {
        id: '20002',
        key: anchorKey,
        projectKey: 'CHK',
        summary: 'Implement async CSV invoice export worker',
        statusName: 'In Progress',
        adfSections: [
          { ordinal: 0, headingText: 'Acceptance Criteria', level: 2, blockCount: 3 },
          { ordinal: 1, headingText: 'Webhook Payload Contract', level: 2, blockCount: 2 },
        ],
        summaryChanged: false,
        descriptionChanged: true,
        capturedDescriptionFingerprint: mk.baselineRoot.slice(0, 12),
        currentDescriptionFingerprint: mk.currentRoot.slice(0, 12),
      },
      parent: null,
      subtasks: [],
      dependencies: [
        {
          id: '20001',
          key: 'CHK-1',
          direction: 'is blocked by',
          summary: 'Provision signed S3 invoice export bucket',
          statusName: 'In Progress',
          isNewSinceCheckpoint: false,
          changedFields: ['status'],
        },
      ],
      confluencePages: [
        {
          id: '4227350',
          title: 'Invoice Export Architecture PRD',
          versionNumber: 4,
          capturedVersionNumber: 3,
          status: 'current',
          webui: '/spaces/CHK/pages/4227350',
          adfSectionCount: 3,
          structuralDiff: {
            facetChanges: [],
            sectionDiffs: [
              { changeType: 'section_modified', liveHeading: 'Webhook Retry & Timeout SLA' },
            ],
          },
          isNewSinceCheckpoint: false,
          changedBadges: ['v3 → v4'],
        },
      ],
    },
  };
}
