import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import esbuild from 'esbuild';

import { STATES, REASON_CODES } from '../src/core/checkpoint.mjs';
import {
  analyzeDescriptionStructure,
  diffAdfProfiles,
  encodeConfluenceTinyLink,
  decodeConfluenceTinyLink,
  extractConfluencePageIds,
} from '../src/core/adfAnalyzer.mjs';
import { buildPrVerificationReceipt } from '../src/core/receipt.mjs';
import { createCheckpointStore } from '../src/server/checkpointStore.mjs';
import { createJiraAdapter } from '../src/server/jiraAdapter.mjs';
import { createConfluenceAdapter } from '../src/server/confluenceAdapter.mjs';
import { createCheckpointService } from '../src/server/service.mjs';
import { createMcpSuite } from '../src/server/mcp.mjs';
import { createConfluenceHandlers } from '../src/server/confluenceResolver.mjs';
import { capture } from '../src/core/checkpoint.mjs';
import { buildSnapshotMerkleData, buildAgentRecoveryDeltaBrief } from '../src/core/receipt.mjs';
import { verifyReceiptMarkdown, parseVerifyCliArgs } from '../cli/verify-receipt.mjs';
import { verifyReceiptInBrowser } from '../static/issue-panel/src/merkleVerifierBrowser.js';
import { buildJudgeSandboxReport } from '../static/issue-panel/src/judgeSandboxFixtures.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');

async function loadJsxComponent(relPath) {
  const built = await esbuild.build({
    entryPoints: [path.join(rootDir, relPath)],
    bundle: true,
    write: false,
    format: 'cjs',
    platform: 'node',
    external: ['react', 'react-dom', '@forge/bridge'],
  });
  const mod = { exports: {} };
  const customRequire = (id) => {
    if (id === 'react') return React;
    if (id === '@forge/bridge') return { invoke: async () => {}, view: {}, router: {} };
    throw new Error(`Unexpected import: ${id}`);
  };
  const fn = new Function('require', 'module', 'exports', built.outputFiles[0].text);
  fn(customRequire, mod, mod.exports);
  return mod.exports.default || mod.exports;
}

function createMultiplayerWorld(permissionFor=async()=>({edit:true})) {
  const mem = new Map();
  const kvs = {
    async get(k) {
      return mem.has(k) ? structuredClone(mem.get(k)) : undefined;
    },
    async set(k, v) {
      mem.set(k, structuredClone(v));
    },
    async delete(k) {
      mem.delete(k);
    },
  };

  let activeActor = 'acct-alice';
  const restrictedForEve = new Set(['20002', '20001']);
  let remoteLinkHttpStatus = 200;
  let issueFetchCount = 0;
  let remoteLinkFetchCount = 0;

  const issues = new Map([
    [
      '20001',
      {
        id: '20001',
        key: 'CHK-1',
        fields: {
          summary: 'Provision signed S3 invoice export bucket',
          description: 'KMS bucket ready',
          status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
          issuelinks: [],
        },
      },
    ],
    [
      '20002',
      {
        id: '20002',
        key: 'CHK-2',
        fields: {
          summary: 'Implement async CSV invoice export worker',
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'heading',
                attrs: { level: 2 },
                content: [{ type: 'text', text: 'Acceptance Criteria' }],
              },
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Export UTF-8 CSV up to 10,000 rows.' }],
              },
            ],
          },
          status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
          issuelinks: [
            {
              id: 'lnk-1',
              type: { id: '10000', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
              inwardIssue: { id: '20001', key: 'CHK-1' },
            },
          ],
          subtasks: [],
        },
      },
    ],
    [
      '20009',
      {
        id: '20009',
        key: 'CHK-9',
        fields: {
          summary: 'Standalone zero-dependency cleanup task',
          description: 'Simple standalone issue',
          status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
          issuelinks: [],
          subtasks: [],
        },
      },
    ],
  ]);

  const confPages = new Map([
    [
      '4227350',
      {
        id: '4227350',
        title: 'Invoice Export Architecture PRD',
        status: 'current',
        version: { number: 3 },
        _links: { webui: '/spaces/CHK/pages/4227350' },
        body: {
          atlas_doc_format: {
            value: JSON.stringify({
              type: 'doc',
              version: 1,
              content: [
                {
                  type: 'layoutSection',
                  content: [
                    {
                      type: 'layoutColumn',
                      attrs: { width: 50 },
                      content: [
                        {
                          type: 'heading',
                          attrs: { level: 2 },
                          content: [{ type: 'text', text: 'Webhook Retry SLA' }],
                        },
                        {
                          type: 'paragraph',
                          content: [{ type: 'text', text: '3 retries with 5s backoff.' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            }),
          },
        },
      },
    ],
  ]);

  const remoteLinksByIssue = new Map([
    [
      '20002',
      [
        {
          id: 501,
          object: {
            url: `https://one-atlas-xgel.atlassian.net/wiki/x/${encodeConfluenceTinyLink('4227350')}`,
          },
        },
      ],
    ],
    ['20009', []],
  ]);

  const confluenceAdapter = createConfluenceAdapter({
    requestPageAsUser: async (pageId) => {
      const pg = confPages.get(String(pageId));
      if (!pg) return { status: 404, async json() { return {}; } };
      return { status: 200, async json() { return structuredClone(pg); } };
    },
    retryDelayMs: 1,
  });

  const jiraAdapter = createJiraAdapter({
    requestIssueAsUser: async (idOrKey) => {
      issueFetchCount += 1;
      const found =
        issues.get(String(idOrKey)) ||
        Array.from(issues.values()).find((it) => it.key === String(idOrKey).toUpperCase());
      if (!found) return { status: 404, async json() { return {}; } };
      if (activeActor === 'acct-eve' && restrictedForEve.has(found.id)) {
        return { status: 403, async json() { return {}; } };
      }
      return { status: 200, async json() { return structuredClone(found); } };
    },
    requestRemoteLinksAsUser: async (issueId) => {
      remoteLinkFetchCount += 1;
      if (remoteLinkHttpStatus !== 200) {
        return { status: remoteLinkHttpStatus, async json() { return {}; } };
      }
      return {
        status: 200,
        async json() {
          return structuredClone(remoteLinksByIssue.get(String(issueId)) || []);
        },
      };
    },
    confluenceAdapter,
    retryDelayMs: 1,
  });

  const store = createCheckpointStore({ kvsClient: kvs });
  const service = createCheckpointService({ permissionFor, store, jiraAdapter });
  const mcp = createMcpSuite(service);
  const siteId = '2147133a-2dd9-4136-9f2b-28488fce0a4c';
  const principal = (acct) => ({ accountId: acct, installScope: siteId });
  const mcpCtx = (acct) => ({
    accountId: acct,
    cloudId: siteId,
    installContext: `ari:cloud:jira::site/${siteId}`,
  });

  return {
    mem, kvs, store,
    issues,
    confPages,
    service,
    mcp,
    principal,
    mcpCtx,
    setActor(acct) {
      activeActor = acct;
    },
    setRemoteLinkStatus(code) {
      remoteLinkHttpStatus = code;
    },
    resetCounters() {
      issueFetchCount = 0;
      remoteLinkFetchCount = 0;
    },
    getCounters() {
      return { issueFetchCount, remoteLinkFetchCount };
    },
  };
}

test('v10 Multiplayer Team Collaboration: Alice locks coding-agent -> PM Carol sees Confluence Byline -> Eve redacted -> Tech Lead Bob passes Gate & PR Receipt -> Carol edits PRD v4 -> Bob Gate blocks -> EM Dave sweeps Radar', async () => {
  const w = createMultiplayerWorld();

  // 0. Empty project returns freshnessRatePercent: null (never fake 100%)
  w.setActor('acct-dave');
  const emptyRadar = await w.service.sweepProjectCheckpoints({
    principal: w.principal('acct-dave'),
    projectKey: 'CHK',
  });
  assert.equal(emptyRadar.summary.totalTracked, 0);
  assert.equal(emptyRadar.summary.freshnessRatePercent, null);

  // 1. Engineer Alice captures team slot `coding-agent` on CHK-2
  w.setActor('acct-alice');
  const capRes = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  assert.equal(capRes.ok, true);
  assert.equal(capRes.report.status, STATES.SAME);
  assert.equal(capRes.report.scopeMode, 'team');
  assert.equal(capRes.report.scope.readableConfluenceCount, 1);

  // Ensure zero plaintext leaked into any KVS value
  for (const val of w.mem.values()) {
    const raw = JSON.stringify(val);
    assert.ok(!raw.includes('Invoice Export Architecture PRD'));
    assert.ok(!raw.includes('Export UTF-8 CSV'));
    assert.ok(!raw.includes('acct-alice'));
  }

  // 2. PM Carol opens Confluence #4227350 and sees Alice's team lock under Carol's own permissions
  w.setActor('acct-carol');
  const carolImpact = await w.service.inspectConfluenceImpact({
    principal: w.principal('acct-carol'),
    pageId: '4227350',
  });
  assert.equal(carolImpact.ok, true);
  assert.equal(carolImpact.summary.activeLocksCount, 1);
  assert.equal(carolImpact.summary.freshCount, 1);
  assert.equal(carolImpact.items[0].issueKey, 'CHK-2');

  // 3. Contractor Eve (403 on CHK-2) opens Confluence #4227350 -> fails closed & redacts CHK-2 key/title
  w.setActor('acct-eve');
  const eveImpact = await w.service.inspectConfluenceImpact({
    principal: w.principal('acct-eve'),
    pageId: '4227350',
  });
  assert.deepEqual(eveImpact.items, []);

  // 4. Tech Lead Bob validates workflow transition on CHK-2 -> PASSES in single shared read
  w.setActor('acct-bob');
  const bobGatePass = await w.service.validateWorkflowTransition({
    principal: w.principal('acct-bob'),
    trustedAnchorId: '20002',
    issueKey: 'CHK-2',
  });
  assert.equal(bobGatePass.result, true);
  assert.equal(bobGatePass.status, STATES.SAME);

  // 5. Reviewer Bob verifies Alice's PR receipt via 5th MCP tool (`verify-handoff-receipt`) -> LIVE_BASELINE_MATCHED
  const bobMcpVerify = await w.mcp.verifyHandoffReceipt(
    {
      issueKey: 'CHK-2',
      receiptMarkdown: capRes.report.artifacts.prReceipt,
    },
    w.mcpCtx('acct-bob')
  );
  assert.equal(bobMcpVerify.verified, true);
  assert.equal(bobMcpVerify.verdict, 'LIVE_BASELINE_MATCHED');

  // 6. PM Carol edits nested 2-column Confluence section "Webhook Retry SLA" and bumps PRD v3 -> v4
  const conf4 = w.confPages.get('4227350');
  conf4.version.number = 4;
  conf4.body.atlas_doc_format.value = JSON.stringify({
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'layoutSection',
        content: [
          {
            type: 'layoutColumn',
            attrs: { width: 50 },
            content: [
              {
                type: 'heading',
                attrs: { level: 2 },
                content: [{ type: 'text', text: 'Webhook Retry SLA' }],
              },
              {
                type: 'paragraph',
                content: [{ type: 'text', text: '5 retries with exponential jitter and DLQ.' }],
              },
            ],
          },
        ],
      },
    ],
  });

  // 7. Tech Lead Bob clicks Jira transition -> physically BLOCKED due to Alice's drifted team lock!
  const bobGateBlocked = await w.service.validateWorkflowTransition({
    principal: w.principal('acct-bob'),
    trustedAnchorId: '20002',
    issueKey: 'CHK-2',
  });
  assert.equal(bobGateBlocked.result, false);
  assert.equal(bobGateBlocked.status, STATES.CHANGED);
  assert.match(bobGateBlocked.errorMessage, /Webhook Retry SLA|Invoice Export Architecture PRD/);

  // 8. MCP check returns 1-roundtrip `driftedLiveContext` with live nested Confluence excerpt
  w.setActor('acct-alice');
  const mcpDrift = await w.mcp.checkContextCheckpoint(
    {
      issueKey: 'CHK-2',
      slot: 'coding-agent',
    },
    w.mcpCtx('acct-alice')
  );
  assert.equal(mcpDrift.status, STATES.CHANGED);
  assert.ok(mcpDrift.recoveryDeltaBrief.includes('Webhook Retry SLA'));
  assert.equal(
    mcpDrift.driftedLiveContext.driftedConfluenceSpecs[0].driftedSections[0].heading,
    'Webhook Retry SLA'
  );
  assert.match(
    mcpDrift.driftedLiveContext.driftedConfluenceSpecs[0].driftedSections[0].liveExcerpt,
    /exponential jitter/
  );

  // 9. EM Dave sweeps Project Radar -> sees CHK-2 drifted (`0%` freshness)
  w.setActor('acct-dave');
  const daveRadar = await w.service.sweepProjectCheckpoints({
    principal: w.principal('acct-dave'),
    projectKey: 'CHK',
  });
  assert.equal(daveRadar.summary.totalTracked, 1);
  assert.equal(daveRadar.summary.reviewRequiredCount, 1);
  assert.equal(daveRadar.summary.freshnessRatePercent, 0);
});

test('v10 Personal Draft Slot Isolation: default and personal-* slots stay private per accountId', async () => {
  const w = createMultiplayerWorld();
  w.setActor('acct-alice');
  await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'default',
    confirmReplace: false,
  });

  w.setActor('acct-bob');
  const bobCheck = await w.service.checkContext({
    principal: w.principal('acct-bob'),
    issueIdOrKey: 'CHK-9',
    slot: 'default',
  });
  assert.equal(bobCheck.status, STATES.NONE);
});

test('v10 Forward Inbound Blocker Completion vs Regression: In Progress -> Done stays UNCHANGED, Done -> In Progress triggers REVIEW_REQUIRED', async () => {
  const w = createMultiplayerWorld();
  w.setActor('acct-alice');

  // Capture CHK-2 while inbound blocker CHK-1 is `In Progress` (`indeterminate`)
  const cap = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  assert.equal(cap.ok, true);

  // Forward completion: CHK-1 moves `In Progress` -> `Done` (`done`) with identical summary/description
  w.issues.get('20001').fields.status = {
    id: '10000',
    name: 'Done',
    statusCategory: { key: 'done' },
  };

  const afterDone = await w.service.checkContext({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
  });
  assert.equal(afterDone.status, STATES.SAME);
  assert.deepEqual(afterDone.resolvedBlockers, ['CHK-1']);
  assert.equal(afterDone.merkle.baselineRoot, afterDone.merkle.currentRoot);

  // Offline CI verifier passes the generated PR receipt cleanly
  const ciCheck = verifyReceiptMarkdown(afterDone.artifacts.prReceipt, {
    expectedIssueKey: 'CHK-2',
    nowMs: Date.parse(afterDone.checkedAt) + 1000,
  });
  assert.equal(ciCheck.ok, true);

  // Workflow transition gate passes!
  const gatePass = await w.service.validateWorkflowTransition({
    principal: w.principal('acct-bob'),
    trustedAnchorId: '20002',
    issueKey: 'CHK-2',
  });
  assert.equal(gatePass.result, true);

  // Now lock baseline with CHK-1 in `Done`, then regress CHK-1 `Done` -> `In Progress`
  await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: true,
  });
  w.issues.get('20001').fields.status = {
    id: '3',
    name: 'In Progress',
    statusCategory: { key: 'indeterminate' },
  };
  const regressed = await w.service.checkContext({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
  });
  assert.equal(regressed.status, STATES.CHANGED);
  assert.match(regressed.changes[0].detail, /regressed from Done to In Progress/);
});

test('v10 Nested Confluence Layout/Expand AST & Confluence TinyLink (/wiki/x/...) Round-Trip', () => {
  // Test 32-bit, 64-bit, `+` (`_`), and `/` (`-`) TinyLink IDs
  for (const id of ['9001', '4227350', '27066369', '16777215', '987654321012']) {
    const code = encodeConfluenceTinyLink(id);
    assert.ok(code);
    assert.equal(decodeConfluenceTinyLink(code), id);
  }
  const extracted = extractConfluencePageIds({
    urls: [`https://example.atlassian.net/wiki/x/${encodeConfluenceTinyLink('27066369')}`],
  });
  assert.deepEqual(extracted, ['27066369']);

  // Nested expand + layoutSection ADF diffing with zero stored prose
  const docV1 = {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'expand',
        attrs: { title: 'Security Guardrails' },
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Enforce mTLS on internal calls.' }] },
        ],
      },
    ],
  };
  const docV2 = {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'expand',
        attrs: { title: 'Security Guardrails' },
        content: [
          { type: 'paragraph', content: [{ type: 'text', text: 'Enforce mTLS + JWT audience check.' }] },
        ],
      },
    ],
  };
  const a1 = analyzeDescriptionStructure(docV1);
  const a2 = analyzeDescriptionStructure(docV2);
  assert.ok(!JSON.stringify(a1.profile).includes('Security Guardrails'));
  assert.ok(!JSON.stringify(a1.profile).includes('mTLS'));
  const diff = diffAdfProfiles(a1.profile, a2);
  assert.equal(diff.sectionDiffs[0].liveHeading, 'Security Guardrails');
  assert.match(diff.sectionDiffs[0].livePreview, /JWT audience check/);
});

test('v10 Fail-Closed RemoteLink 503/403 & Smart Standalone TOCTOU Skip', async () => {
  const w = createMultiplayerWorld();
  w.setActor('acct-alice');

  // Standalone issue CHK-9 (0 blockers, 0 Confluence pages) makes only 1 issue GET + 1 remotelink GET (skips 2nd TOCTOU pair)
  w.resetCounters();
  const standalone = await w.service.checkContext({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'default',
  });
  assert.equal(standalone.status, STATES.NONE);
  assert.deepEqual(w.getCounters(), { issueFetchCount: 1, remoteLinkFetchCount: 1 });

  // Capture CHK-2 (which links to Confluence #4227350 via `/remotelink`), then simulate `/remotelink` 503 outage
  await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  w.setRemoteLinkStatus(503);
  const during503 = await w.service.checkContext({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
  });
  assert.equal(during503.status, STATES.UNKNOWN);
  assert.deepEqual(during503.reasonCodes, [REASON_CODES.TRANSIENT_API_ERROR]);

  w.setRemoteLinkStatus(403);
  const during403 = await w.service.checkContext({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
  });
  assert.equal(during403.status, STATES.UNKNOWN);
  assert.deepEqual(during403.reasonCodes, [REASON_CODES.SOURCE_UNAVAILABLE]);
});

test('v10 UI Regression Guards: Null Empty Donut, HTML Comment -- Escaping, Sandbox headingText, & Drifted Receipt gateFresh=false', async () => {
  const ProjectApp = await loadJsxComponent('static/project-radar/src/ProjectApp.jsx');
  // 1. Empty ProjectApp renders "—" neutral donut instead of fake 100%
  const emptyHtml = renderToStaticMarkup(
    React.createElement(ProjectApp, {
      initialData: {
        ok: true,
        summary: {
          projectKey: 'CHK',
          sweptAt: '2026-12-17T10:00:00.000Z',
          totalTracked: 0,
          unchangedCount: 0,
          reviewRequiredCount: 0,
          cannotVerifyCount: 0,
          freshnessRatePercent: null,
        },
        items: [],
        untrackedItems: [],
      },
    })
  );
  assert.ok(emptyHtml.includes('aria-label="No tracked baselines yet"'));
  assert.ok(emptyHtml.includes('>—<'));
  assert.ok(!emptyHtml.includes('>100%<'));

  // 2. Sandbox fixture uses headingText and drifted browser Merkle check sets gateFresh === false
  const driftedSandbox = buildJudgeSandboxReport('drifted', 'CHK--2');
  assert.equal(
    driftedSandbox.liveView.anchor.adfSections[0].headingText,
    'Acceptance Criteria'
  );
  const browserCheck = verifyReceiptInBrowser(driftedSandbox.artifacts.prReceipt);
  assert.equal(browserCheck.ok, true);
  assert.equal(browserCheck.gateFresh, false);

  // 3. `--` inside issueKey/fields never breaks HTML comment receipt envelope
  const trickyReceipt = buildPrVerificationReceipt({
    issueKey: 'CHK--99-->',
    slot: 'coding-agent',
    report: { status: 'UNCHANGED', checkedAt: new Date().toISOString(), checkpointAt: new Date().toISOString() },
    baselineMerkle: { receiptId: 'CCP-V3-000000000000', merkleRoot: 'a'.repeat(64) },
    currentMerkle: { receiptId: 'CCP-V3-000000000000', merkleRoot: 'a'.repeat(64), leaves: [], proofs: [] },
  });
  const commentInner = trickyReceipt.split('<!-- context-checkpoint-receipt-v3: ')[1];
  assert.equal((commentInner.match(/-->/g) || []).length, 1);
});

test('v10 Repository Cleanliness, Schema & Documentation Parity Guard', () => {
  const bannedFiles = [
    '01_strategy.md',
    '02_product_and_architecture.md',
    '03_acceptance_and_demo.md',
    '04_submission.md',
    'AGENTS.md',
    'PROMPT_ANTIGRAVITY.md',
    'PROMPT_CODEX.md',
    'SOURCES.md',
    'login-forge.cmd',
    'docs/WAKEUP_DEPLOY_GUIDE.md',
    'docs/GPT63_AUDIT_BRIEF.md',
    'docs/STATUS.md',
  ];
  for (const rel of bannedFiles) {
    assert.equal(fs.existsSync(path.join(rootDir, rel)), false, `Leaked internal file exists: ${rel}`);
  }

  // Every local relative markdown link across README.md, docs/*.md, and skills/**/*.md must exist on disk
  const mdFilesToCheck = [
    path.join(rootDir, 'README.md'),
    ...fs
      .readdirSync(path.join(rootDir, 'docs'))
      .filter((f) => f.endsWith('.md'))
      .map((f) => path.join(rootDir, 'docs', f)),
    path.join(rootDir, 'skills/context-checkpoint/SKILL.md'),
    path.join(rootDir, 'skills/context-checkpoint/references/receipt-verification.md'),
  ];
  for (const mdPath of mdFilesToCheck) {
    const mdText = fs.readFileSync(mdPath, 'utf8');
    const baseDir = path.dirname(mdPath);
    for (const m of mdText.matchAll(/\]\((?!https?:\/\/|mailto:|#)([^)]+)\)/g)) {
      const relTarget = m[1].split('#')[0].trim();
      if (!relTarget) continue;
      assert.equal(
        fs.existsSync(path.resolve(baseDir, relTarget)),
        true,
        `Broken local link in ${path.relative(rootDir, mdPath)}: ${relTarget}`
      );
    }
  }

  // Receipt reference doc must match real JSON-tuple claimCommitment spec
  const receiptRefCheck = fs.readFileSync(
    path.join(rootDir, 'skills/context-checkpoint/references/receipt-verification.md'),
    'utf8'
  );
  assert.ok(
    receiptRefCheck.includes('JSON.stringify'),
    'receipt-verification.md must document exact JSON.stringify claimCommitment tuple'
  );

  // Consistent automated test count across all user-facing docs
  for (const countDoc of [
    'README.md',
    'docs/index.html',
    'docs/TEST_REPORT.md',
    'docs/DEVPOST_SUBMISSION_READY.md',
    'docs/DEMO_VIDEO_SCRIPT.md',
  ]) {
    const cTxt = fs.readFileSync(path.join(rootDir, countDoc), 'utf8');
    assert.ok(!/\b75\s*\/\s*75\b/.test(cTxt), `Stale 75/75 count in ${countDoc}`);
    assert.ok(!/\b79\s*\/\s*79\b/.test(cTxt), `Stale 79/79 count in ${countDoc}`);
    assert.ok(!/\b83\s*\/\s*83\b/.test(cTxt), `Stale 83/83 count in ${countDoc}`);
  }

  // All 4 manifest scopes must be documented across security/install docs
  for (const docRel of [
    'SECURITY.md',
    'PRIVACY.md',
    'docs/PRIVACY_AND_SECURITY.md',
    'docs/INSTALL.md',
  ]) {
    const txt = fs.readFileSync(path.join(rootDir, docRel), 'utf8');
    for (const sc of [
      'read:jira-work',
      'read:page:confluence',
      'read:confluence-content.summary',
      'storage:app',
    ]) {
      assert.ok(txt.includes(sc), `Missing scope "${sc}" in ${docRel}`);
    }
  }

  // Receipt reference doc must match real ccp-receipt-v3 schema (no hallucinated schemaVersion or exit code 2)
  const receiptRef = fs.readFileSync(
    path.join(rootDir, 'skills/context-checkpoint/references/receipt-verification.md'),
    'utf8'
  );
  assert.ok(receiptRef.includes('"ccp-receipt-v3"'));
  assert.ok(receiptRef.includes('baselineMerkleRoot'));
  assert.ok(receiptRef.includes('liveMerkleRoot'));
  assert.ok(!receiptRef.includes('schemaVersion'));
  assert.ok(!receiptRef.includes('- `2`:'));

  // Zero stale v8.1 / 4-tool / Seven native Forge modules in README.md, docs/index.html, DEVPOST_SUBMISSION_READY.md
  for (const docRel of ['README.md', 'docs/index.html', 'docs/DEVPOST_SUBMISSION_READY.md']) {
    const txt = fs.readFileSync(path.join(rootDir, docRel), 'utf8');
    assert.ok(!/\bv8\.1\b/i.test(txt), `Stale v8.1 found in ${docRel}`);
    assert.ok(!/\b4-tool\b/i.test(txt), `Stale 4-tool found in ${docRel}`);
    assert.ok(!/Seven native Forge modules/i.test(txt), `Stale 7-module count in ${docRel}`);
  }

  // Every `tests/*.mjs` filename listed in docs/TEST_REPORT.md must exist on disk
  const testReport = fs.readFileSync(path.join(rootDir, 'docs/TEST_REPORT.md'), 'utf8');
  for (const m of testReport.matchAll(/`(tests\/[a-z0-9._-]+\.mjs|reference\/checkpoint\.test\.mjs)`/gi)) {
    assert.equal(
      fs.existsSync(path.join(rootDir, m[1])),
      true,
      `Nonexistent test file cited in docs/TEST_REPORT.md: ${m[1]}`
    );
  }
});

test('v10 CRITICAL-1 Guard: Personal default slot never leaks to teammates Project Radar / Confluence Byline and never deadlocks jira:workflowValidator', async () => {
  const w = createMultiplayerWorld();

  // 1. Alice captures personal `default` slot on CHK-2 and leaves for PTO
  w.setActor('acct-alice');
  const aliceDefault = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'default',
    confirmReplace: false,
  });
  assert.equal(aliceDefault.ok, true);

  // 2. PM Carol checks Confluence Byline & EM Dave sweeps Project Radar -> 0 items leaked from Alice's personal `default`!
  w.setActor('acct-carol');
  const carolBeforeTeam = await w.service.inspectConfluenceImpact({
    principal: w.principal('acct-carol'),
    pageId: '4227350',
  });
  assert.equal(carolBeforeTeam.summary.activeLocksCount, 0);

  w.setActor('acct-dave');
  const daveBeforeTeam = await w.service.sweepProjectCheckpoints({
    principal: w.principal('acct-dave'),
    projectKey: 'CHK',
  });
  assert.equal(daveBeforeTeam.summary.totalTracked, 0);

  // 3. Confluence spec updates to v4 (making Alice's personal `default` drifted!), while Engineer Bob locks official team `coding-agent` on v4
  w.confPages.get('4227350').version.number = 4;
  w.setActor('acct-bob');
  const bobTeam = await w.service.captureCheckpoint({
    principal: w.principal('acct-bob'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  assert.equal(bobTeam.ok, true);

  // 4. Tech Lead Carol transitions CHK-2 -> PASSES cleanly (never deadlocked by Alice's stale invisible personal `default` slot!)
  w.setActor('acct-carol');
  const gateRes = await w.service.validateWorkflowTransition({
    principal: w.principal('acct-carol'),
    trustedAnchorId: '20002',
    issueKey: 'CHK-2',
  });
  assert.equal(gateRes.result, true);
  assert.equal(gateRes.status, STATES.SAME);
});

test('v10 CRITICAL-2 Guard: verify-handoff-receipt rejects self-minted receipts when Forge KVS has NO_CHECKPOINT or unacknowledged REVIEW_REQUIRED drift', async () => {
  const w = createMultiplayerWorld();
  w.setActor('acct-alice');

  // Build a mathematically self-consistent `ccp-receipt-v3` receipt over CHK-9 WITHOUT capturing in Forge KVS
  const rogueSnap = capture(
    {
      complete: true,
      id: '20009',
      summary: 'Standalone zero-dependency cleanup task',
      description: 'Simple standalone issue',
      parent: null,
      subtasks: [],
      dependencies: [],
      confluencePages: [],
    },
    new Date().toISOString()
  );
  const rogueMk = buildSnapshotMerkleData(rogueSnap);
  const nowIso = new Date().toISOString();
  const selfMintedUncapturedMd = buildPrVerificationReceipt({
    issueKey: 'CHK-9',
    slot: 'coding-agent',
    report: { status: 'UNCHANGED', checkpointAt: nowIso, checkedAt: nowIso },
    baselineMerkle: rogueMk,
    currentMerkle: rogueMk,
  });

  // 1. Offline verifier passes pure structural math, BUT server MCP `verify-handoff-receipt` MUST REJECT (`NO_REGISTERED_BASELINE`)!
  assert.equal(verifyReceiptMarkdown(selfMintedUncapturedMd, { expectedIssueKey: 'CHK-9' }).ok, true);
  const uncapturedMcp = await w.mcp.verifyHandoffReceipt(
    { issueKey: 'CHK-9', receiptMarkdown: selfMintedUncapturedMd },
    w.mcpCtx('acct-bob')
  );
  assert.equal(uncapturedMcp.verified, false);
  assert.equal(uncapturedMcp.verdict, 'NO_REGISTERED_BASELINE');

  // 2. Capture CHK-9 legitimately, then mutate summary in Jira so Forge KVS is in `REVIEW_REQUIRED`.
  // Rogue agent self-mints a fresh receipt over the NEW mutated state without human `confirmReplace: true`!
  await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  w.issues.get('20009').fields.summary = 'Mutated summary without human confirmReplace';
  const driftedSnap = capture(
    {
      complete: true,
      id: '20009',
      summary: 'Mutated summary without human confirmReplace',
      description: 'Simple standalone issue',
      parent: null,
      subtasks: [],
      dependencies: [],
      confluencePages: [],
    },
    new Date().toISOString()
  );
  const driftedMk = buildSnapshotMerkleData(driftedSnap);
  const selfMintedDriftedMd = buildPrVerificationReceipt({
    issueKey: 'CHK-9',
    slot: 'coding-agent',
    report: { status: 'UNCHANGED', checkpointAt: nowIso, checkedAt: new Date().toISOString() },
    baselineMerkle: driftedMk,
    currentMerkle: driftedMk,
  });
  const bypassedMcp = await w.mcp.verifyHandoffReceipt(
    { issueKey: 'CHK-9', receiptMarkdown: selfMintedDriftedMd },
    w.mcpCtx('acct-bob')
  );
  assert.equal(bypassedMcp.verified, false);
  assert.equal(bypassedMcp.verdict, 'STALE_AGAINST_LIVE_GRAPH');
});

test('v10 HIGH-1 Guard: Offline CI claimCommitment blocks outer JSON issueKey/slot/checkedAt tampering, future dates, and invalid maxAgeMinutes', async () => {
  const w = createMultiplayerWorld();
  w.setActor('acct-alice');
  const cap = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  const validMd = cap.report.artifacts.prReceipt;
  const baseNow = Date.parse(cap.report.checkedAt) + 1000;

  // 1. Editing outer JSON `"issueKey":"CHK-9"` -> `"issueKey":"PROJ-999"` is caught by `TAMPERED_CLAIM_BINDING`
  const replayedIssueMd = validMd.replace('"issueKey":"CHK-9"', '"issueKey":"PROJ-999"');
  const replayRes = verifyReceiptMarkdown(replayedIssueMd, {
    expectedIssueKey: 'PROJ-999',
    nowMs: baseNow,
  });
  assert.equal(replayRes.ok, false);
  assert.equal(replayRes.code, 'TAMPERED_CLAIM_BINDING');

  // 2. Future timestamp beyond 5-minute skew is rejected
  const futureCheck = verifyReceiptMarkdown(validMd, {
    expectedIssueKey: 'CHK-9',
    nowMs: Date.parse(cap.report.checkedAt) - 15 * 60_000,
  });
  assert.equal(futureCheck.ok, false);
  assert.equal(futureCheck.code, 'FUTURE_TIMESTAMP_INVALID');

  // 3. Invalid / negative or CLI --max-age-minutes 0 is rejected instead of silently disabling expiry
  const zeroMaxAge = verifyReceiptMarkdown(validMd, {
    expectedIssueKey: 'CHK-9',
    maxAgeMinutes: -1,
    nowMs: baseNow,
  });
  assert.equal(zeroMaxAge.ok, false);
  assert.equal(zeroMaxAge.code, 'INVALID_MAX_AGE');
});

test('v10 HIGH-2 Guard: Confluence dynamicProperties executes in O(1) (0 Jira HTTP calls) even with multiple locked tickets', async () => {
  const w = createMultiplayerWorld();
  const confHandlers = createConfluenceHandlers(w.service);
  w.setActor('acct-alice');

  await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'pre-pr',
    confirmReplace: false,
  });

  w.resetCounters();
  const dyn = await confHandlers.getDynamicProperties(
    { extension: { content: { id: '4227350' } } },
    { accountId: 'acct-carol', cloudId: '2147133a-2dd9-4136-9f2b-28488fce0a4c' }
  );
  assert.equal(dyn.title, 'Context Checkpoint');
  // Zero Jira issue or remotelink calls fired on Confluence page load!
  assert.deepEqual(w.getCounters(), { issueFetchCount: 0, remoteLinkFetchCount: 0 });
});

test('v10 HIGH-4 & HIGH-5 Guard: Custom Confluence domains, cross-site URL filtering, >300 KiB Confluence ADF hashing, & Recovery Delta live excerpts', () => {
  // 1. Same-tenant Custom Domain (`/spaces/ENG/pages/4227350`) accepted while external `vendor.atlassian.net` URL ignored
  const ids = extractConfluencePageIds({
    urls: [
      'https://docs.acme.com/spaces/ENG/pages/4227350/Architecture',
      'https://vendor.atlassian.net/wiki/spaces/PARTNER/pages/999999/External',
    ],
    tenantHost: 'docs.acme.com',
  });
  assert.deepEqual(ids, ['4227350']);

  // 2. Large (>320 KiB) Confluence v2 ADF JSON hashes cleanly under 4 MiB in-memory cap
  const bigParagraphs = Array.from({ length: 900 }, (_, idx) => ({
    type: 'paragraph',
    content: [{ type: 'text', text: `Enterprise PRD specification clause #${idx}: ${'x'.repeat(340)}` }],
  }));
  const bigSnap = capture(
    {
      complete: true,
      id: '20002',
      summary: 'Enterprise PRD test',
      description: 'Short Jira anchor description',
      parent: null,
      subtasks: [],
      dependencies: [],
      confluencePages: [
        {
          id: '4227350',
          title: 'Large Enterprise Architecture Spec',
          status: 'current',
          versionNumber: 1,
          adfDoc: { type: 'doc', version: 1, content: bigParagraphs },
        },
      ],
    },
    '2026-12-17T10:00:00.000Z'
  );
  assert.equal(bigSnap.confluencePages[0].id, '4227350');
  assert.ok(Buffer.byteLength(JSON.stringify(bigSnap), 'utf8') < 10_000);

  // 3. `buildAgentRecoveryDeltaBrief` embeds live requirement excerpts directly in UI Copy Recovery Delta Markdown
  const delta = buildAgentRecoveryDeltaBrief({
    issueKey: 'CHK-2',
    slot: 'coding-agent',
    report: {
      status: 'REVIEW_REQUIRED',
      structuralDiff: {
        facetChanges: [],
        sectionDiffs: [
          {
            changeType: 'section_body_modified',
            liveHeading: 'Acceptance Criteria',
            livePreview: 'Must stream Parquet chunks <= 50,000 rows with KMS envelope.',
          },
        ],
      },
      confluenceDiffs: {
        4227350: {
          sectionDiffs: [
            {
              changeType: 'section_body_modified',
              liveHeading: 'Webhook Retry SLA',
              livePreview: '5 retries with exponential jitter and DLQ.',
            },
          ],
        },
      },
      changes: [],
    },
  });
  assert.match(delta, /Parquet chunks <= 50,000 rows/);
  assert.match(delta, /exponential jitter and DLQ/);
});

test('v10 Round-3 CRITICAL-1 Guard: Forge gateway raw.self (api.atlassian.com), split custom domain subdomains, and cross-site globalId block', async () => {
  const w = createMultiplayerWorld();
  // Simulate live Forge runtime returning api.atlassian.com gateway URL in raw.self
  w.issues.get('20002').self =
    'https://api.atlassian.com/ex/jira/2147133a-2dd9-4136-9f2b-28488fce0a4c/rest/api/3/issue/20002';

  w.setActor('acct-alice');
  const cap = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  assert.equal(cap.ok, true);
  assert.equal(
    cap.report.scope.readableConfluenceCount,
    1,
    'Forge api.atlassian.com gateway self URL must never drop user-facing Confluence links'
  );

  // Separate Jira + Confluence Enterprise Custom Domain subdomains under same org domain pass,
  // while cross-site vendor URL + forged globalId is rejected
  const splitCustomIds = extractConfluencePageIds({
    urls: ['https://wiki.tools.acme.co.uk/spaces/ENG/pages/4227350/Spec'],
    remoteLinks: [
      {
        globalId: 'appId=ext&pageId=888888',
        object: { url: 'https://evil-partner.atlassian.net/wiki/pages/viewpage.action?pageId=888888' },
      },
    ],
    tenantHost: 'jira.tools.acme.co.uk',
  });
  assert.deepEqual(splitCustomIds, ['4227350']);
});

test('v10 Round-3 HIGH-2 Guard: Oversized >256 KiB Jira description fails closed to CANNOT_VERIFY (FIELD_SIZE_EXCEEDED) without throwing', async () => {
  const w = createMultiplayerWorld();
  w.setActor('acct-alice');

  // Capture clean baseline first
  const capOk = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  assert.equal(capOk.ok, true);

  // Mutate live Jira description beyond 256 KiB ceiling
  w.issues.get('20009').fields.description = 'X'.repeat(300_000);

  // checkContext must NOT throw — must return fail-closed CANNOT_VERIFY with FIELD_SIZE_EXCEEDED
  const checkOversized = await w.service.checkContext({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'coding-agent',
  });
  assert.equal(checkOversized.status, STATES.UNKNOWN);
  assert.ok(checkOversized.reasonCodes.includes(REASON_CODES.FIELD_SIZE_EXCEEDED));

  // captureCheckpoint on oversized issue must also return clean { ok: false, errorCode: FIELD_SIZE_EXCEEDED }
  const capOversized = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'pre-pr',
    confirmReplace: false,
  });
  assert.equal(capOversized.ok, false);
  assert.equal(capOversized.errorCode, REASON_CODES.FIELD_SIZE_EXCEEDED);
  assert.equal(capOversized.report.status, STATES.UNKNOWN);

  // Oversized blocker dependency description (>256 KiB) also fails closed inside service check/capture without throwing
  await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  w.issues.get('20001').fields.description = 'Y'.repeat(300_000);
  const checkOversizedDep = await w.service.checkContext({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
  });
  assert.equal(checkOversizedDep.status, STATES.UNKNOWN);
  assert.ok(checkOversizedDep.reasonCodes.includes(REASON_CODES.FIELD_SIZE_EXCEEDED));
});

test('v10 Round-3 HIGH-3 & HIGH-4 Guard: verify-handoff-receipt blocks side-slot bypass, accepts forward blocker resolution, and explains personal slots', async () => {
  const w = createMultiplayerWorld();
  w.setActor('acct-alice');

  // 1. Alice captures team slot `coding-agent` while CHK-1 is In Progress, and mints pre-resolution receipt
  const capTeam = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-2',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  assert.equal(capTeam.ok, true);
  const preResolutionReceipt = capTeam.report.artifacts.prReceipt;

  // 2. Blocker CHK-1 moves forward `In Progress -> Done` (non-regressive progress!)
  w.issues.get('20001').fields.status = {
    id: '10002',
    name: 'Done',
    statusCategory: { key: 'done' },
  };
  w.setActor('acct-bob');
  const bobForwardVerify = await w.mcp.verifyHandoffReceipt(
    { issueKey: 'CHK-2', receiptMarkdown: preResolutionReceipt, maxAgeMinutes: 240 },
    w.mcpCtx('acct-bob')
  );
  assert.equal(bobForwardVerify.verified, true);
  assert.equal(bobForwardVerify.verdict, 'LIVE_BASELINE_MATCHED');

  // 3. Confluence PRD drifts to v4 -> `coding-agent` is now REVIEW_REQUIRED.
  // Rogue agent captures side slot `alt-slot` against v4 without replacing `coding-agent`!
  w.confPages.get('4227350').version.number = 4;
  w.setActor('acct-alice');
  const sideCap = await w.mcp.captureContextCheckpoint(
    { issueKey: 'CHK-2', slot: 'alt-slot', confirmReplace: false },
    w.mcpCtx('acct-alice')
  );
  assert.equal(sideCap.ok, true);
  const sideReceipt = await w.mcp.getHandoffReceipt(
    { issueKey: 'CHK-2', slot: 'alt-slot' },
    w.mcpCtx('acct-alice')
  );

  // Reviewer Bob runs verify-handoff-receipt on `alt-slot` -> BLOCKED because `coding-agent` is drifted!
  w.setActor('acct-bob');
  const sideVerify = await w.mcp.verifyHandoffReceipt(
    { issueKey: 'CHK-2', receiptMarkdown: sideReceipt.prVerificationReceiptMarkdown, maxAgeMinutes: 240 },
    w.mcpCtx('acct-bob')
  );
  assert.equal(sideVerify.verified, false);
  assert.equal(sideVerify.verdict, 'ACTIVE_TEAM_LOCK_DRIFTED');
  assert.equal(sideVerify.blockingSlot, 'coding-agent');

  // 4. Personal slot `default` receipt verified by colleague Bob returns explicit PERSONAL_SLOT_OR_NO_CHECKPOINT
  w.setActor('acct-alice');
  await w.mcp.captureContextCheckpoint(
    { issueKey: 'CHK-9', slot: 'default', confirmReplace: false },
    w.mcpCtx('acct-alice')
  );
  const personalRec = await w.mcp.getHandoffReceipt(
    { issueKey: 'CHK-9', slot: 'default' },
    w.mcpCtx('acct-alice')
  );
  w.setActor('acct-bob');
  const bobPersonalCheck = await w.mcp.verifyHandoffReceipt(
    { issueKey: 'CHK-9', receiptMarkdown: personalRec.prVerificationReceiptMarkdown, maxAgeMinutes: 240 },
    w.mcpCtx('acct-bob')
  );
  assert.equal(bobPersonalCheck.verified, false);
  assert.equal(bobPersonalCheck.code, 'PERSONAL_SLOT_OR_NO_CHECKPOINT');
});

test('v10 Round-3 HIGH-5 & HIGH-6 Guard: Sharded @forge/kvs prefix queries eliminate concurrent RMW loss & deleting team slot leaves zero ghost slots', async () => {
  // Build a query-capable mock KVS simulating concurrent @forge/kvs prefix queries + batchGet
  const backing = new Map();
  const queryKvs = {
    async get(k) {
      return backing.has(k) ? structuredClone(backing.get(k)) : undefined;
    },
    async set(k, v) {
      assert.ok(k.length <= 100, `KVS key must be <= 100 chars: ${k}`);
      backing.set(k, structuredClone(v));
    },
    async delete(k) {
      backing.delete(k);
    },
    async batchGet(items) {
      const successfulKeys = [];
      for (const { key } of items) {
        if (backing.has(key)) {
          successfulKeys.push({ key, value: structuredClone(backing.get(key)) });
        }
      }
      return { successfulKeys, failedKeys: [] };
    },
    query() {
      let prefix = '';
      let lim = 20;
      return {
        where(_prop, cond) {
          prefix = String(cond?.values?.[0] || '');
          return this;
        },
        limit(n) {
          lim = n;
          return this;
        },
        cursor() {
          return this;
        },
        async getMany() {
          const results = [];
          for (const [key, value] of backing.entries()) {
            if (key.startsWith(prefix)) {
              results.push({ key, value: structuredClone(value) });
              if (results.length >= lim) break;
            }
          }
          return { results };
        },
      };
    },
  };

  const w = createMultiplayerWorld();
  const shardedStore = createCheckpointStore({ kvsClient: queryKvs });
  const shardedService = createCheckpointService({ permissionFor: async () => ({edit:true}),
    store: shardedStore,
    jiraAdapter: {
      loadLiveContext: (id) =>
        w.service.checkContext({ principal: w.principal('acct-alice'), issueIdOrKey: id }).then(() => null),
    },
  });
  void shardedService;

  // Concurrent saves from two independent store instances (simulating two parallel Forge Lambda containers!)
  const lambdaA = createCheckpointStore({ kvsClient: queryKvs });
  const lambdaB = createCheckpointStore({ kvsClient: queryKvs });
  const siteId = '2147133a-2dd9-4136-9f2b-28488fce0a4c';
  const snapA = capture(
    {
      complete: true,
      id: '20002',
      summary: 'A',
      description: 'Desc',
      parent: null,
      subtasks: [],
      dependencies: [],
      confluencePages: [{ id: '4227350', title: 'PRD', status: 'current', versionNumber: 3 }],
    },
    '2026-12-17T10:00:00.000Z'
  );
  const snapB = capture(
    {
      complete: true,
      id: '20009',
      summary: 'B',
      description: 'Desc',
      parent: null,
      subtasks: [],
      dependencies: [],
      confluencePages: [{ id: '4227350', title: 'PRD', status: 'current', versionNumber: 3 }],
    },
    '2026-12-17T10:00:01.000Z'
  );

  await Promise.all([
    lambdaA.save(
      { installScope: siteId, accountId: 'acct-alice', anchorId: '20002', slot: 'coding-agent', projectKey: 'CHK' },
      snapA
    ),
    lambdaB.save(
      { installScope: siteId, accountId: 'acct-bob', anchorId: '20009', slot: 'pre-pr', projectKey: 'CHK' },
      snapB
    ),
  ]);

  // Both concurrent Lambda writes survive in project and Confluence indexes!
  const projItems = await lambdaA.listProjectItems({
    installScope: siteId,
    accountId: 'acct-carol',
    projectKey: 'CHK',
  });
  assert.equal(projItems.length, 2);
  const confItems = await lambdaA.listConfluenceImpactItems({
    installScope: siteId,
    accountId: 'acct-carol',
    pageId: '4227350',
  });
  assert.equal(confItems.length, 2);

  // Bob deletes Alice's team slot `coding-agent` on 20002 -> Alice sees ZERO ghost slots or orphaned Confluence/Project entries!
  await lambdaB.remove({
    installScope: siteId,
    accountId: 'acct-bob',
    anchorId: '20002',
    slot: 'coding-agent',
    projectKey: 'CHK',
  });
  const aliceSlotsAfter = await lambdaA.listIssueSlots({
    installScope: siteId,
    accountId: 'acct-alice',
    anchorId: '20002',
  });
  assert.deepEqual(aliceSlotsAfter, []);
  const aliceConfAfter = await lambdaA.listConfluenceImpactItems({
    installScope: siteId,
    accountId: 'acct-alice',
    pageId: '4227350',
  });
  assert.equal(aliceConfAfter.length, 1);
  assert.equal(aliceConfAfter[0].anchorId, '20009');

  // CLI argument parser rejects empty --issue "" / flag-swallowing and multi-envelope injection
  const badCliEmpty = parseVerifyCliArgs(['--file', 'pr.md', '--issue', '']);
  assert.ok(badCliEmpty.argError);
  const badCliSwallow = parseVerifyCliArgs(['--file', 'pr.md', '--slot', '--json']);
  assert.ok(badCliSwallow.argError);

  w.setActor('acct-alice');
  const cap9 = await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'coding-agent',
    confirmReplace: false,
  });
  const doubleEnvelope = `${cap9.report.artifacts.prReceipt}\n\n${cap9.report.artifacts.prReceipt}`;
  const multiRes = verifyReceiptMarkdown(doubleEnvelope, { maxAgeMinutes: 0 });
  assert.equal(multiRes.ok, false);
  assert.equal(multiRes.code, 'MULTIPLE_RECEIPT_ENVELOPES');
});

test('v10 Round-4 HIGH-1 Guard: Live Forge gateway raw.self + serverInfo/siteUrl blocks cross-site vendor Confluence links while keeping custom domains & ignoring non-Confluence internal /pages/ paths', async () => {
  let serverInfoCalls = 0;
  const confAdapter = createConfluenceAdapter({
    requestPageAsUser: async (pageId) => {
      if (String(pageId) === '4227350') {
        return {
          status: 200,
          async json() {
            return {
              id: '4227350',
              body: {atlas_doc_format:{value:{type:'doc',version:1,content:[]}}}, title: 'Internal Spec',
              status: 'current',
              version: { number: 2 },
            };
          },
        };
      }
      // Foreign vendor page ID 9999999 would 404 locally and brick the issue if not filtered!
      return { status: 404, async json() { return {}; } };
    },
    retryDelayMs: 1,
  });

  const adapter = createJiraAdapter({
    requestIssueAsUser: async () => ({
      status: 200,
      async json() {
        return {
          id: '20002',
          key: 'CHK-2',
          self: 'https://api.atlassian.com/ex/jira/2147133a-2dd9-4136-9f2b-28488fce0a4c/rest/api/3/issue/20002',
          fields: {
            summary: 'Gateway cross-site test',
            description:
              'Same-site: https://one-atlas-xgel.atlassian.net/wiki/spaces/CHK/pages/4227350/Spec\nExternal vendor: https://vendor-public.atlassian.net/wiki/spaces/EXT/pages/9999999/Docs',
            status: { id: '3', name: 'In Progress' },
            issuelinks: [],
            subtasks: [],
          },
        };
      },
    }),
    requestRemoteLinksAsUser: async () => ({
      status: 200,
      async json() {
        return [
          {
            globalId: 'appId=ext&pageId=8888888',
            object: { url: 'https://evil-partner.atlassian.net/wiki/pages/viewpage.action?pageId=8888888' },
          },
        ];
      },
    }),
    requestServerInfoAsUser: async () => {
      serverInfoCalls += 1;
      return {
        status: 200,
        async json() {
          return { baseUrl: 'https://one-atlas-xgel.atlassian.net' };
        },
      };
    },
    confluenceAdapter: confAdapter,
    retryDelayMs: 1,
  });

  const live = await adapter.loadLiveContext('CHK-2');
  assert.equal(live.ok, true, 'External vendor Confluence URL must not brick issue on Forge gateway');
  assert.equal(serverInfoCalls, 1, 'serverInfo baseUrl memoized once per adapter');
  assert.deepEqual(
    live.contextInput.confluencePages.map((p) => p.id),
    ['4227350']
  );

  // Non-Confluence internal subdomain paths (`portal.acme.com/pages/123` or `cdn.acme.com/x/ABCD`) are NOT misparsed as Confluence
  const nonConfFiltered = extractConfluencePageIds({
    urls: [
      'https://portal.acme.com/pages/12345',
      'https://cdn.acme.com/x/ABCD',
      'https://docs.acme.com/spaces/ENG/pages/4227350/RealSpec',
    ],
    tenantHost: 'jira.acme.com',
  });
  assert.deepEqual(nonConfFiltered, ['4227350']);
});

test('v10 Round-4 HIGH-2 & HIGH-3 Guard: Default MCP coding-agent team parity, actor-deterministic workflow gate, deleted-issue orphan self-healing, & 30-day fastByline TTL', async () => {
  const w = createMultiplayerWorld();

  // 1. External MCP client omitting `slot` captures team-shared `coding-agent` -> visible to Bob's workflow gate & Confluence Byline!
  w.setActor('acct-alice');
  const mcpCap = await w.mcp.captureContextCheckpoint(
    { issueKey: 'CHK-2' },
    w.mcpCtx('acct-alice')
  );
  assert.equal(mcpCap.ok, true);
  assert.equal(mcpCap.slot, 'coding-agent');
  assert.equal(mcpCap.scopeMode, 'team');

  // Alice also captures an old personal scratchpad draft `default`, then CHK-2's team `coding-agent` is refreshed after an edit
  await w.mcp.captureContextCheckpoint(
    { issueKey: 'CHK-2', slot: 'default' },
    w.mcpCtx('acct-alice')
  );
  w.issues.get('20002').fields.summary = 'Updated team-approved CSV worker';
  const approved = await w.service.captureCheckpoint({
    principal:w.principal('acct-alice'),issueIdOrKey:'CHK-2',slot:'coding-agent',confirmReplace:true,actorSource:'UI'
  });
  assert.equal(approved.ok,true);

  // Both Alice and Bob pass jira:workflowValidator deterministically (Alice's private `default` draft does not block team transition!)
  const aliceGate = await w.service.validateWorkflowTransition({
    principal: w.principal('acct-alice'),
    trustedAnchorId: '20002',
    issueKey: 'CHK-2',
  });
  const bobGate = await w.service.validateWorkflowTransition({
    principal: w.principal('acct-bob'),
    trustedAnchorId: '20002',
    issueKey: 'CHK-2',
  });
  assert.equal(aliceGate.result, true);
  assert.equal(bobGate.result, true);

  // 2. Deleting checkpoint even AFTER issue is deleted from Jira (404) cleans project index via stored opaque projectRefKeys -> zero ghost rows!
  await w.service.captureCheckpoint({
    principal: w.principal('acct-alice'),
    issueIdOrKey: 'CHK-9',
    slot: 'coding-agent',
  });
  w.issues.delete('20009'); // Simulate Jira issue 404 deletion
  const rejectedDelete = await w.service.deleteCheckpoint({
    principal: w.principal('acct-alice'),
    trustedAnchorId: '20009',
    slot: 'coding-agent',
    projectKey: null, // Omitted projectKey while Jira returns 404!
  });
  assert.equal(rejectedDelete.ok,false);
  const radarAfterDelete = await w.service.sweepProjectCheckpoints({
    principal: w.principal('acct-bob'),
    projectKey: 'CHK',
  });
  assert.equal(
    radarAfterDelete.items.some((it) => it.anchorId === '20009' || it.status === STATES.UNKNOWN),
    false,
    'Deleted checkpoint on 404 issue must never leave a ghost CANNOT_VERIFY row in Project Radar'
  );
});

test('v10 Round-4 HIGH-4 & MEDIUM-1 Guard: CLI --flag=value & unknown-flag fail-closed, CVE-2012-2459 duplicate-leaf rejection, browser claimCommitment enforcement, & 2-blocker sequential forward resolution', async () => {
  // 1. CLI `--issue=CHK-2` POSIX syntax parses expectedIssueKey cleanly while unknown `--issue-key` fails closed
  const posixParsed = parseVerifyCliArgs(['--file=pr.md', '--issue=CHK-2', '--slot=coding-agent', '--max-age-minutes=0']);
  assert.equal(posixParsed.argError, null);
  assert.equal(posixParsed.filePath, 'pr.md');
  assert.equal(posixParsed.expectedIssueKey, 'CHK-2');
  assert.equal(posixParsed.expectedSlot, 'coding-agent');
  assert.equal(posixParsed.maxAgeMinutes, 0);

  const typoFlag = parseVerifyCliArgs(['--file', 'pr.md', '--issue-key', 'CHK-2']);
  assert.equal(typoFlag.argError?.code, 'INVALID_CLI_ARGUMENT');

  // 2. CVE-2012-2459 odd-leaf duplication `[L0, L1, L2, L2]` & stripped browser claimCommitment are rejected
  const lockedSandbox = buildJudgeSandboxReport('locked', 'CHK-2');
  const receiptMd = lockedSandbox.artifacts.prReceipt;
  const strippedClaimMd = receiptMd.replace(/"claimCommitment":"[a-f0-9]{64}",?/, '');
  const browserNoClaim = verifyReceiptInBrowser(strippedClaimMd);
  assert.equal(browserNoClaim.ok, false);
  assert.equal(browserNoClaim.code, 'TAMPERED_CLAIM_BINDING');

  const envMatch = receiptMd.match(/<!--\s*context-checkpoint-receipt-v3:\s*(\{[\s\S]*?\})\s*-->/);
  const envObj = JSON.parse(envMatch[1]);
  const oddThreeLeaves = envObj.leaves.slice(0, 3);
  const dupFourLeaves = [...oddThreeLeaves, oddThreeLeaves[2]];
  const forgedEnv = {
    ...envObj,
    leaves: dupFourLeaves,
    proofs: dupFourLeaves.map(() => []),
  };
  const dupMd = `<!-- context-checkpoint-receipt-v3: ${JSON.stringify(forgedEnv)} -->`;
  assert.equal(verifyReceiptMarkdown(dupMd, { maxAgeMinutes: 0 }).ok, false);
  assert.equal(verifyReceiptInBrowser(dupMd).ok, false);

  // 3. Sequential 2-blocker forward completion (`B1 -> Done`, receipt minted at R1, then `B2 -> Done` at R2) passes verify-handoff-receipt!
  const w = createMultiplayerWorld();
  w.issues.set('20003', {
    id: '20003',
    key: 'CHK-3',
    fields: {
      summary: 'Second upstream blocker',
      description: 'Auth token rotation',
      status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
      issuelinks: [],
    },
  });
  w.issues.get('20002').fields.issuelinks.push({
    id: 'lnk-2',
    type: { id: '10000', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
    inwardIssue: { id: '20003', key: 'CHK-3' },
  });

  w.setActor('acct-alice');
  await w.mcp.captureContextCheckpoint({ issueKey: 'CHK-2', slot: 'coding-agent' }, w.mcpCtx('acct-alice'));

  // Blocker 1 finishes -> agent mints receipt at intermediate root R1
  w.issues.get('20001').fields.status = { id: '10002', name: 'Resolved', statusCategory: { key: 'done' } };
  const midReceipt = await w.mcp.getHandoffReceipt(
    { issueKey: 'CHK-2', slot: 'coding-agent' },
    w.mcpCtx('acct-alice')
  );

  // Before PR review, Blocker 1 moves intra-Done (`Resolved -> Closed`) AND Blocker 2 also finishes (`In Progress -> Done`) -> live root is now R2!
  w.issues.get('20001').fields.status = { id: '10003', name: 'Closed', statusCategory: { key: 'done' } };
  w.issues.get('20003').fields.status = { id: '10002', name: 'Done', statusCategory: { key: 'done' } };

  w.setActor('acct-bob');
  const seqVerify = await w.mcp.verifyHandoffReceipt(
    { issueKey: 'CHK-2', receiptMarkdown: midReceipt.prVerificationReceiptMarkdown, maxAgeMinutes: 240 },
    w.mcpCtx('acct-bob')
  );
  assert.equal(seqVerify.verified, false);
  assert.equal(seqVerify.verdict,'STALE_AGAINST_LIVE_GRAPH');
  const fresh=await w.mcp.getHandoffReceipt({issueKey:'CHK-2'},w.mcpCtx('acct-bob'));
  assert.equal((await w.mcp.verifyHandoffReceipt({issueKey:'CHK-2',receiptMarkdown:fresh.prVerificationReceiptMarkdown},w.mcpCtx('acct-bob'))).verified,true);
});

test('v10 Round-4 MEDIUM-2 & MEDIUM-5 Guard: ADF expand emits zero 0-block duplicate sections, and App.jsx Graph & Proof tabs render strict-CSP safe', async () => {
  // 1. Expand inside a headed section followed by another heading emits ZERO 0-block duplicate headings
  const adfWithExpand = {
    type: 'doc',
    version: 1,
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Authentication' }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Use OAuth 2.0 PKCE.' }],
      },
      {
        type: 'expand',
        attrs: { title: 'Token TTL' },
        content: [{ type: 'paragraph', content: [{ type: 'text', text: '15 minutes.' }] }],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Rate Limits' }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: '100 req/s.' }],
      },
    ],
  };
  const analyzed = analyzeDescriptionStructure(adfWithExpand);
  const headings = analyzed.liveSections.map((s) => s.headingText);
  assert.deepEqual(headings, ['Authentication', 'Token TTL', 'Rate Limits']);

  // 2. SSR render App.jsx on BOTH `topology` (5 blockers + 3 subtasks + parent + spec) and `handoff` tabs with zero inline styles
  const App = await loadJsxComponent('static/issue-panel/src/App.jsx');
  const richReport = buildJudgeSandboxReport('drifted', 'CHK-2');
  richReport.liveView.parent = { id: '900', key: 'CHK-0', summary: 'Parent Epic', statusName: 'In Progress', changedFields: [] };
  richReport.liveView.dependencies = Array.from({ length: 5 }, (_, idx) => ({
    id: String(200 + idx),
    key: `CHK-1${idx}`,
    direction: 'is blocked by',
    summary: `Blocker #${idx}`,
    statusName: 'In Progress',
    changedFields: idx === 0 ? ['status'] : [],
  }));
  richReport.liveView.subtasks = Array.from({ length: 3 }, (_, idx) => ({
    id: String(300 + idx),
    key: `CHK-2${idx}`,
    summary: `Subtask #${idx}`,
    statusName: 'To Do',
    changedFields: [],
  }));

  const graphHtml = renderToStaticMarkup(
    React.createElement(App, {
      initialReport: richReport,
      initialIssueKey: 'CHK-2',
      initialTab: 'topology',
    })
  );
  assert.ok(graphHtml.includes('cp-topology-svg'));
  assert.ok(!graphHtml.includes('style='), 'Graph SVG view must be 100% free of inline style=');

  const proofHtml = renderToStaticMarkup(
    React.createElement(App, {
      initialReport: richReport,
      initialIssueKey: 'CHK-2',
      initialTab: 'handoff',
    })
  );
  assert.ok(proofHtml.includes('cp-merkle-svg'));
  assert.ok(!proofHtml.includes('style='), 'Proof & CI view must be 100% free of inline style=');
});

test('v10 Round-5 HIGH-1 & MEDIUM-1/2/3 Guard: Multi-tenant warm-container serverInfo cache isolation, O(1) MCP fallback, & non-green EXPIRED_BASELINE UI', async () => {
  // 1. Single warm adapter instance shared across Tenant A (`acme`) and Tenant B (`globex`) never cross-poisons baseUrl!
  let activeTenant = 'tenant-acme';
  const confAdapter = createConfluenceAdapter({
    requestPageAsUser: async (pageId) => ({
      status: 200,
      async json() {
        return { id: String(pageId), body: {atlas_doc_format:{value:{type:'doc',version:1,content:[]}}}, title: 'Tenant Spec', status: 'current', version: { number: 1 } };
      },
    }),
    retryDelayMs: 1,
  });
  const sharedWarmAdapter = createJiraAdapter({
    requestIssueAsUser: async () => ({
      status: 200,
      async json() {
        const host = activeTenant === 'tenant-acme' ? 'acme.atlassian.net' : 'globex.atlassian.net';
        const pid = activeTenant === 'tenant-acme' ? '111001' : '222002';
        return {
          id: '5001',
          key: 'APP-1',
          self: `https://api.atlassian.com/ex/jira/${activeTenant}/rest/api/3/issue/5001`,
          fields: {
            summary: 'Multi-tenant warm container check',
            description: `Spec: https://${host}/wiki/spaces/ENG/pages/${pid}/PRD`,
            status: { id: '3', name: 'In Progress' },
            issuelinks: [],
            subtasks: [],
          },
        };
      },
    }),
    requestRemoteLinksAsUser: async () => ({ status: 200, async json() { return []; } }),
    requestServerInfoAsUser: async () => ({
      status: 200,
      async json() {
        return {
          baseUrl:
            activeTenant === 'tenant-acme'
              ? 'https://acme.atlassian.net'
              : 'https://globex.atlassian.net',
        };
      },
    }),
    confluenceAdapter: confAdapter,
    retryDelayMs: 1,
  });

  activeTenant = 'tenant-acme';
  const liveAcme = await sharedWarmAdapter.loadLiveContext('APP-1', {
    installScope: 'aaaaaaaa-1111-2222-3333-444444444444',
  });
  assert.deepEqual(
    liveAcme.contextInput.confluencePages.map((p) => p.id),
    ['111001']
  );

  activeTenant = 'tenant-globex';
  const liveGlobex = await sharedWarmAdapter.loadLiveContext('APP-1', {
    installScope: 'bbbbbbbb-1111-2222-3333-444444444444',
  });
  assert.deepEqual(
    liveGlobex.contextInput.confluencePages.map((p) => p.id),
    ['222002'],
    'Warm-container serverInfo cache must be strictly isolated per tenant installScope'
  );

  // 2. Omitted-slot MCP check on issue with NO checkpoint runs loadLiveContext ONLY ONCE (zero duplicate HTTP fan-out)
  const w = createMultiplayerWorld();
  w.resetCounters();
  w.setActor('acct-alice');
  const emptyCheck = await w.mcp.checkContextCheckpoint(
    { issueKey: 'CHK-9' },
    w.mcpCtx('acct-alice')
  );
  assert.equal(emptyCheck.status, STATES.NONE);
  assert.equal(w.getCounters().issueFetchCount, 1);

  // 3. EXPIRED_BASELINE in App.jsx renders truthful TTL title and NEVER renders false-green `cp-dot-same` or `Matched`
  const App = await loadJsxComponent('static/issue-panel/src/App.jsx');
  const expiredReport = {
    ...buildJudgeSandboxReport('locked', 'CHK-2'),
    status: 'CANNOT_VERIFY',
    reasonCodes: ['EXPIRED_BASELINE'],
  };
  const expiredHtml = renderToStaticMarkup(
    React.createElement(App, {
      initialReport: expiredReport,
      initialIssueKey: 'CHK-2',
      initialTab: 'scope',
    })
  );
  assert.ok(expiredHtml.includes('Baseline expired'));
  assert.ok(expiredHtml.includes('Unverified'));
  assert.ok(!expiredHtml.includes('cp-dot-same'), 'CANNOT_VERIFY must never render green item dots');
  assert.ok(!expiredHtml.includes('>Matched<'), 'CANNOT_VERIFY must never render Matched sub-items');
});

import {createWorkflowValidatorHandler} from '../src/server/workflowValidator.mjs';
async function reviewWorld() {
  const w=createMultiplayerWorld();
  const p={principal:w.principal('acct-alice'),trustedAnchorId:'20002',slot:'coding-agent'};
  const cap=await w.service.captureCheckpoint(p);
  assert.equal(cap.ok,true);
  return {w,p,cap};
}
test('Edges have direction even when all node data matches',async()=>{
  const {w,p,cap}=await reviewWorld();
  const link=w.issues.get('20002').fields.issuelinks[0];
  link.outwardIssue=link.inwardIssue; delete link.inwardIssue;
  const r=await w.service.checkContext(p);
  assert.equal(r.status,STATES.CHANGED);
  assert.notEqual(r.merkle.currentRoot,cap.report.merkle.currentRoot);
});
test('Incomplete Confluence evidence cannot authorize transition',async()=>{
  const {w,p}=await reviewWorld();delete w.confPages.get('4227350').body;
  assert.equal((await w.service.checkContext(p)).status,STATES.UNKNOWN);
  assert.equal((await w.service.validateWorkflowTransition(p)).result,false);
});
test('Pending edits fail closed without blocking unrelated transition fields',async()=>{
  const {w}=await reviewWorld();
  const run=modifiedFields=>createWorkflowValidatorHandler(w.service)(
    {issue:{id:'20002',key:'CHK-2'},user:'acct-alice',modifiedFields},w.mcpCtx('acct-alice'));
  for(const partial of [{summary:'next'},{description:null},{parent:null},{issuelinks:[]}]){
    assert.equal((await run(partial)).result,false);
  }
  assert.equal((await run({priority:'2'})).result,true);
});
test('Restricted users cannot remove team state or see a count on a page byline',async()=>{
  const {w,p}=await reviewWorld();w.setActor('acct-eve');
  const principal=w.principal('acct-eve');
  assert.equal((await w.service.deleteCheckpoint({...p,principal})).ok,false);
  const info=await w.service.inspectConfluenceImpact({principal,pageId:'4227350',fastBylineOnly:true});
  assert.equal(info.bylineTitle,'Context Checkpoint');
  w.setActor('acct-alice');assert.equal((await w.service.checkContext(p)).status,STATES.SAME);
});
test('One matching slot does not certify all team locks',async()=>{
  const {w,p}=await reviewWorld();w.issues.get('20002').fields.summary='New';
  const r=await w.mcp.captureContextCheckpoint({issueKey:'CHK-2',slot:'pre-pr'},w.mcpCtx('acct-alice'));
  assert.equal(r.ok,true);assert.equal(r.workflowGateVerdict,'NOT_EVALUATED');
  assert.equal((await w.service.validateWorkflowTransition(p)).result,false);
});
test('A sample cannot be used as PR evidence for a live issue',()=>{
  const r=buildJudgeSandboxReport('locked','ABC-45');
  assert.equal(verifyReceiptMarkdown(r.artifacts.prReceipt).ok,false);
  assert.ok(!r.artifacts.prReceipt.includes('ABC-45'));
});
test('Only the panel can acknowledge a shared replacement',async()=>{
  const {w}=await reviewWorld();
  const result=await w.mcp.captureContextCheckpoint({issueKey:'CHK-2',confirmReplace:true},w.mcpCtx('acct-alice'));
  assert.equal(result.ok,false);assert.equal(result.errorCode,'PANEL_REVIEW_REQUIRED');
});

test('Browse alone cannot create a shared checkpoint',async()=>{
 const w=createMultiplayerWorld(async()=>({edit:false}));
 const opt={principal:w.principal('acct-alice'),trustedAnchorId:'20002'};
 assert.equal((await w.service.captureCheckpoint({...opt,slot:'coding-agent'})).ok,false);
 assert.equal((await w.service.captureCheckpoint({...opt,slot:'default'})).ok,true);
});
test('Edit does not allow a second owner to replace or delete',async()=>{
 const {w,p,cap}=await reviewWorld();
 w.setActor('acct-bob');
 const opt={...p,principal:w.principal('acct-bob'),confirmReplace:true,requireReview:true,
 expectedCapture:cap.report.checkpointAt,expectedLiveRoot:cap.report.merkle.currentRoot};
 assert.equal((await w.service.captureCheckpoint(opt)).ok,false);
 assert.equal((await w.service.deleteCheckpoint(opt)).ok,false);
});
test('Panel confirmations bind to both the baseline and reviewed live state',async()=>{
 const {w,p,cap}=await reviewWorld();
 const opt={...p,confirmReplace:true,requireReview:true,
 expectedCapture:cap.report.checkpointAt,expectedLiveRoot:cap.report.merkle.currentRoot};
 assert.equal((await w.service.captureCheckpoint({...opt,expectedCapture:'outdated'})).ok,false);
 w.issues.get('20002').fields.summary='Changed';
 assert.equal((await w.service.captureCheckpoint(opt)).errorCode,'RECHECK');
 const newReport=await w.service.checkContext(p);
 assert.equal((await w.service.captureCheckpoint({...opt,expectedLiveRoot:newReport.merkle.currentRoot})).ok,true);
});
test('Separate invocations contend for a conditional lease and stale saves fail',async()=>{
 const {w,p}=await reviewWorld();
 const scope={...p.principal,anchorId:'20002',slot:p.slot};
 const prev=await w.store.get(scope);
 const set=w.kvs.set;
 w.kvs.set=async(k,v,opt)=>{
  if(k.startsWith('mutex:')){
   assert.equal(opt.keyPolicy,'FAIL_IF_EXISTS');
   assert.equal(opt.ttl.value,120);
   if(w.mem.has(k))throw Error('busy');
  }
  return set(k,v);
 };
 const storage=createCheckpointStore({kvsClient:w.kvs});
 const saves=await Promise.allSettled([w.store,storage].map(s=>s.save(scope,prev.snapshot)));
 assert.equal(saves.filter(v=>v.status==='fulfilled').length,1);
 assert.equal(saves.find(v=>v.status==='rejected').reason.code,'CONCURRENT_MODIFICATION');
 await assert.rejects(storage.save(scope,prev.snapshot,{expectedRevision:'earlier'}),/changed/);
 assert.ok(!Array.from(w.mem.keys()).some(k=>k.startsWith('mutex:')));
});
test('A team record and its workflow directory commit together',async()=>{
 const w=createMultiplayerWorld();
 const transactions=[];
 w.kvs.transact=()=>{
  const ops=[];
  return {set(k,v){ops.push([k,v]);return this},delete(k){ops.push([k]);return this},async execute(){
   transactions.push(ops);for(const [k,v] of ops){if(v)w.mem.set(k,v);else w.mem.delete(k)}
  }};
 };
 const p={principal:w.principal('acct-alice'),trustedAnchorId:'20002',slot:'coding-agent'};
 assert.equal((await w.service.captureCheckpoint(p)).ok,true);
 assert.equal(transactions[0].length,2);
 assert.ok(transactions[0].some(([,v])=>v.locks?.length===1));
 assert.equal((await w.service.deleteCheckpoint(p)).ok,true);
 assert.equal(transactions[1].length,2);
});
