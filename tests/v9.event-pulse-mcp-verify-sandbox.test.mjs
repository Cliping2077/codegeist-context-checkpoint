import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';

import { createCheckpointStore } from '../src/server/checkpointStore.mjs';
import { createCheckpointService } from '../src/server/service.mjs';
import { createEventPulseHandler } from '../src/server/eventTrigger.mjs';
import { createMcpSuite } from '../src/server/mcp.mjs';
import { parseVerifyCliArgs, verifyReceiptMarkdown } from '../cli/verify-receipt.mjs';
import {
  sha256HexBrowser,
  verifyReceiptInBrowser,
} from '../static/issue-panel/src/merkleVerifierBrowser.js';
import { buildJudgeSandboxReport } from '../static/issue-panel/src/judgeSandboxFixtures.js';

function createInspectableMemoryKvs() {
  const map = new Map();
  return {
    rawMap: map,
    async get(k) {
      const v = map.get(k);
      return v ? JSON.parse(JSON.stringify(v)) : undefined;
    },
    async set(k, v) {
      map.set(k, JSON.parse(JSON.stringify(v)));
    },
    async delete(k) {
      map.delete(k);
    },
  };
}

function makeLiveHarness() {
  let clockMs = Date.now() - 60000;
  const state = {
    summary: 'Implement async CSV invoice export worker',
    description: '## Acceptance Criteria\n- [ ] Emit webhook within 15s\n',
    blockerStatus: 'Done',
    confVersion: 3,
    confBody: '## Webhook Retry & Timeout SLA\nRetry 3x exponential backoff.\n',
    confSections: [
      {
        heading: 'Webhook Retry & Timeout SLA',
        level: 2,
        bodyHash: createHash('sha256').update('v3').digest('hex'),
      },
    ],
  };

  const jiraAdapter = {
    async loadLiveContext(targetRef) {
      if (targetRef !== '20002' && targetRef !== 'CHK-2') {
        return { ok: false, reasonCode: 'ANCHOR_UNAVAILABLE' };
      }
      return {
        ok: true,
        verifiedRemovedIds: [],
        verifiedRemovedConfluenceIds: [],
        contextInput: {
          complete: true,
          id: '20002',
          summary: state.summary,
          description: state.description,
          parent: null,
          subtasks: [],
          dependencies: [
            {
              id: '20001',
              direction: 'is blocked by',
              summary: 'Provision signed S3 export bucket',
              statusId: state.blockerStatus,
              description: 'KMS bucket ready.',
            },
          ],
          confluencePages: [
            {
              id: '4227350',
              title: 'Invoice Export Architecture PRD',
              status: 'current',
              versionNumber: state.confVersion,
              adfDoc: state.confBody,
            },
          ],
        },
        liveView: {
          anchor: {
            id: '20002',
            key: 'CHK-2',
            projectKey: 'CHK',
            summary: state.summary,
            statusName: 'In Progress',
            descriptionPreview: state.description,
            adfSections: [
              {
                heading: 'Acceptance Criteria',
                level: 2,
                bodyHash: createHash('sha256').update(state.description).digest('hex'),
              },
            ],
            adfFacets: null,
            ignoredNonBlockingCount: 0,
          },
          parent: null,
          subtasks: [],
          dependencies: [
            {
              id: '20001',
              key: 'CHK-1',
              direction: 'is blocked by',
              summary: 'Provision signed S3 export bucket',
              statusName: state.blockerStatus,
              descriptionPreview: 'KMS bucket ready.',
            },
          ],
          confluencePages: [
            {
              id: '4227350',
              title: 'Invoice Export Architecture PRD',
              status: 'current',
              versionNumber: state.confVersion,
              webui: '/spaces/CHK/pages/4227350',
              adfSectionCount: 1,
            },
          ],
        },
      };
    },
  };

  const kvs = createInspectableMemoryKvs();
  const store = createCheckpointStore({ kvsClient: kvs, now: () => clockMs });
  const service = createCheckpointService({ permissionFor: async () => ({edit:true}),
    store,
    jiraAdapter,
    now: () => new Date(clockMs),
  });
  const trigger = createEventPulseHandler(store);
  const mcp = createMcpSuite(service);

  return {
    state,
    kvs,
    store,
    service,
    trigger,
    mcp,
    advanceClock(ms) {
      clockMs += ms;
      return new Date(clockMs).toISOString();
    },
  };
}

const SITE_ARI = 'ari:cloud:jira::site/11111111-2222-3333-4444-555555555555';
const CONF_ARI = 'ari:cloud:confluence::site/11111111-2222-3333-4444-555555555555';
const CALLER_CTX = {
  accountId: 'user-alice-001',
  installContext: SITE_ARI,
};

test('v9.0 Zero-Trust Forge Event Trigger records SHA-256 pulses with zero plaintext and enriches MCP/UI reports', async () => {
  const h = makeLiveHarness();

  // 1. Capture baseline at T0 via MCP
  const cap = await h.mcp.captureContextCheckpoint(
    { issueKey: 'CHK-2', slot: 'coding-agent', confirmReplace: false },
    CALLER_CTX
  );
  assert.equal(cap.ok, true);
  assert.equal(cap.status, 'UNCHANGED');
  assert.equal(cap.workflowGateVerdict, 'NOT_EVALUATED');

  // 2. Advance clock & fire real Confluence + Jira product trigger payloads
  const tEvent = h.advanceClock(60_000);
  h.state.confVersion = 4;
  h.state.confBody = '## Webhook Retry & Timeout SLA\nRetry 5x with 30s strict SLA.\n';
  h.state.blockerStatus = 'In Progress';

  const confPulse = await h.trigger(
    {
      eventType: 'avi:confluence:updated:page',
      timestamp: tEvent,
      content: {
        id: '4227350',
        title: 'TOP_SECRET_PRD_TITLE_MUST_NEVER_BE_STORED',
        version: { number: 4 },
      },
    },
    { installContext: CONF_ARI }
  );
  assert.equal(confPulse.recorded, true);
  assert.equal(confPulse.sourceKind, 'confluence');

  const jiraPulse = await h.trigger(
    {
      eventType: 'avi:jira:updated:issue',
      timestamp: tEvent,
      issue: {
        id: '20001',
        key: 'CHK-1',
        fields: { summary: 'TOP_SECRET_ISSUE_SUMMARY_MUST_NEVER_BE_STORED' },
      },
    },
    { installContext: SITE_ARI }
  );
  assert.equal(jiraPulse.recorded, true);
  assert.equal(jiraPulse.sourceKind, 'jira');

  // Verify KVS contains ZERO confidential plaintext or raw entity IDs
  const dumpedKvs = JSON.stringify(Array.from(h.kvs.rawMap.entries()));
  assert.ok(!dumpedKvs.includes('TOP_SECRET_PRD_TITLE_MUST_NEVER_BE_STORED'));
  assert.ok(!dumpedKvs.includes('TOP_SECRET_ISSUE_SUMMARY_MUST_NEVER_BE_STORED'));
  assert.ok(!dumpedKvs.includes('CHK-1'));

  // 3. Single round-trip MCP check returns REVIEW_REQUIRED + embedded recoveryDeltaBrief + liveEventPulse
  h.advanceClock(5_000);
  const chk = await h.mcp.checkContextCheckpoint(
    { issueKey: 'CHK-2', slot: 'coding-agent' },
    CALLER_CTX
  );
  assert.equal(chk.status, 'REVIEW_REQUIRED');
  assert.equal(chk.workflowGateVerdict, 'NOT_EVALUATED');
  assert.equal(chk.liveEventPulse?.postBaselineEventsCount, 2);
  assert.equal(chk.liveEventPulse?.confluenceTriggered, true);
  assert.equal(chk.liveEventPulse?.jiraTriggered, true);
  assert.ok(
    typeof chk.recoveryDeltaBrief === 'string' &&
      chk.recoveryDeltaBrief.includes('Incremental Recovery Delta'),
    'MCP check-context-checkpoint must return recoveryDeltaBrief in 1 round-trip'
  );
  assert.equal(chk.nextRecommendedAction?.action, 'APPLY_RECOVERY_DELTA_AND_REALIGN');
});

test('v9.0 5th MCP Tool (verify-handoff-receipt) passes authentic fresh receipts and rejects tampered, replayed, or stale receipts', async () => {
  const h = makeLiveHarness();
  await h.mcp.captureContextCheckpoint(
    { issueKey: 'CHK-2', slot: 'pre-pr', confirmReplace: false },
    CALLER_CTX
  );
  const rec = await h.mcp.getHandoffReceipt(
    { issueKey: 'CHK-2', slot: 'pre-pr' },
    CALLER_CTX
  );
  assert.equal(rec.ok, true);
  assert.ok(rec.prVerificationReceiptMarkdown.includes('context-checkpoint-receipt-v3'));

  // 1. Authentic & fresh -> LIVE_BASELINE_MATCHED
  const validVerify = await h.mcp.verifyHandoffReceipt(
    {
      issueKey: 'CHK-2',
      slot: 'pre-pr',
      receiptMarkdown: rec.prVerificationReceiptMarkdown,
      maxAgeMinutes: 240,
    },
    CALLER_CTX
  );
  assert.equal(validVerify.verified, true);
  assert.equal(validVerify.verdict, 'LIVE_BASELINE_MATCHED');

  // 2. Cross-issue replay attack -> CRYPTOGRAPHIC_REJECT (ISSUE_KEY_MISMATCH)
  const replayVerify = await h.mcp.verifyHandoffReceipt(
    {
      issueKey: 'CHK-99',
      slot: 'pre-pr',
      receiptMarkdown: rec.prVerificationReceiptMarkdown,
      maxAgeMinutes: 240,
    },
    CALLER_CTX
  );
  assert.equal(replayVerify.verified, false);
  assert.equal(replayVerify.verdict, 'CRYPTOGRAPHIC_REJECT');
  assert.equal(replayVerify.code, 'ISSUE_KEY_MISMATCH');

  // 3. 1-byte leaf hash tamper -> CRYPTOGRAPHIC_REJECT (TAMPERED_MERKLE_TREE)
  const tamperedMd = rec.prVerificationReceiptMarkdown.replace('anchor:20002:', 'anchor:20009:');
  const tamperVerify = await h.mcp.verifyHandoffReceipt(
    {
      issueKey: 'CHK-2',
      slot: 'pre-pr',
      receiptMarkdown: tamperedMd,
      maxAgeMinutes: 240,
    },
    CALLER_CTX
  );
  assert.equal(tamperVerify.verified, false);
  assert.equal(tamperVerify.verdict, 'CRYPTOGRAPHIC_REJECT');
  assert.equal(tamperVerify.code, 'TAMPERED_MERKLE_TREE');

  // 4. Upstream Confluence drifts AFTER receipt was minted -> STALE_AGAINST_LIVE_GRAPH
  h.state.confVersion = 5;
  h.state.confBody = '## Mutated Post-PR Spec\nNew breaking requirement.\n';
  const staleVerify = await h.mcp.verifyHandoffReceipt(
    {
      issueKey: 'CHK-2',
      slot: 'pre-pr',
      receiptMarkdown: rec.prVerificationReceiptMarkdown,
      maxAgeMinutes: 240,
    },
    CALLER_CTX
  );
  assert.equal(staleVerify.verified, false);
  assert.equal(staleVerify.verdict, 'STALE_AGAINST_LIVE_GRAPH');
  assert.ok(typeof staleVerify.recoveryDeltaBrief === 'string');
});

test('v9.0 CLI argument parser & Browser FIPS 180-4 SHA-256 + 30s Judge Sandbox parity', () => {
  // 1. Verify CLI flag parser handles --file + --issue + --slot + --max-age-minutes + --json cleanly
  const parsed = parseVerifyCliArgs([
    '--file',
    'pr-body.md',
    '--issue',
    'CHK-2',
    '--slot',
    'coding-agent',
    '--max-age-minutes',
    '120',
    '--json',
  ]);
  assert.equal(parsed.filePath, 'pr-body.md');
  assert.equal(parsed.expectedIssueKey, 'CHK-2');
  assert.equal(parsed.expectedSlot, 'coding-agent');
  assert.equal(parsed.maxAgeMinutes, 120);
  assert.equal(parsed.jsonOutput, true);

  // 2. Bit-for-bit parity between pure-browser sha256HexBrowser and Node crypto SHA-256
  for (const sample of [
    '',
    'abc',
    'Context Checkpoint v9.0 — Build with context. Ship with confidence.',
    'Multi-block UTF-8 payload 🚀 · ' + 'x'.repeat(300),
  ]) {
    const expected = createHash('sha256').update(sample, 'utf8').digest('hex');
    assert.equal(sha256HexBrowser(sample), expected);
  }

  // 3. Judge 30s Interactive Sandbox generates mathematically valid ccp-receipt-v3 envelopes
  const lockedSandbox = buildJudgeSandboxReport('locked', 'CHK-2');
  const browserOk = verifyReceiptInBrowser(lockedSandbox.artifacts.prReceipt, {
    simulateTamper: false,
  });
  assert.equal(browserOk.ok, true);
  assert.equal(browserOk.gateFresh, true);

  const cliOk = verifyReceiptMarkdown(lockedSandbox.artifacts.prReceipt, {
    expectedIssueKey: 'CHK-2',
    expectedSlot: 'coding-agent',
    maxAgeMinutes: 0,
  });
  assert.equal(cliOk.ok, false);
  assert.equal(cliOk.code,'UNSUPPORTED_SCHEMA');

  const browserTamper = verifyReceiptInBrowser(lockedSandbox.artifacts.prReceipt, {
    simulateTamper: true,
  });
  assert.equal(browserTamper.ok, false);
  assert.equal(browserTamper.code, 'TAMPERED_MERKLE_TREE');
});
