// v3.0 Championship Tests:
// 1. Confluence Cloud `atlas_doc_format` AST section-level drift pinpointing (zero stored prose)
// 2. Jira Parent Epic/Story + Subtasks hierarchy drift & fail-closed permission loss
// 3. Project Drift Radar JQL auto-discovery & batch baseline capture + cross-project injection defense
// 4. Offline Git/CI Cryptographic Merkle Receipt Verifier (`cli/verify-receipt.mjs`) tamper & staleness tests
import test from 'node:test';
import assert from 'node:assert/strict';

import { STATES, REASON_CODES } from '../src/core/checkpoint.mjs';
import { verifyReceiptMarkdown } from '../cli/verify-receipt.mjs';
import { createCheckpointStore } from '../src/server/checkpointStore.mjs';
import { createConfluenceAdapter } from '../src/server/confluenceAdapter.mjs';
import { createJiraAdapter } from '../src/server/jiraAdapter.mjs';
import { createCheckpointService } from '../src/server/service.mjs';
import { createProjectResolverHandlers } from '../src/server/projectResolver.mjs';
import { createMcpSuite } from '../src/server/mcp.mjs';

function makeConfluencePrdAdf(retryPolicyText = 'Exponential backoff: 3 retries, max 30s.') {
  return {
    version: 1,
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Overview' }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: 'Core billing export architecture.' }],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Webhook Retry Policy' }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: retryPolicyText }],
      },
    ],
  };
}

function createV3Harness() {
  const kvsMap = new Map();
  const kvsClient = {
    async get(k) { return kvsMap.has(k) ? structuredClone(kvsMap.get(k)) : undefined; },
    async set(k, v) { kvsMap.set(k, structuredClone(v)); },
    async delete(k) { kvsMap.delete(k); },
  };

  const jiraAllowed = new Set(['10000', '10001', '10002', '10003', '10009']);
  const issues = new Map([
    [
      '10000',
      {
        id: '10000',
        key: 'ENG-10',
        fields: {
          summary: 'Q4 Billing Modernization Epic',
          description: 'Parent epic',
          status: { id: '3', name: 'In Progress' },
          issuelinks: [],
        },
      },
    ],
    [
      '10001',
      {
        id: '10001',
        key: 'ENG-1',
        fields: {
          summary: 'Implement invoice export worker',
          description: 'Deliver streaming export.',
          status: { id: '3', name: 'In Progress' },
          parent: {
            id: '10000',
            key: 'ENG-10',
            fields: {
              summary: 'Q4 Billing Modernization Epic',
              status: { id: '3', name: 'In Progress' },
            },
          },
          subtasks: [
            {
              id: '10003',
              key: 'ENG-3',
              fields: {
                summary: 'Write CSV serializer unit tests',
                status: { id: '10000', name: 'Done' },
              },
            },
          ],
          issuelinks: [
            {
              id: 'lnk-1',
              type: { id: '10000', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
              inwardIssue: { id: '10002', key: 'ENG-2' },
            },
          ],
        },
      },
    ],
    [
      '10002',
      {
        id: '10002',
        key: 'ENG-2',
        fields: {
          summary: 'Ledger schema v2',
          description: 'Ready',
          status: { id: '10000', name: 'Done' },
        },
      },
    ],
    [
      '10003',
      {
        id: '10003',
        key: 'ENG-3',
        fields: {
          summary: 'Write CSV serializer unit tests',
          description: null,
          status: { id: '10000', name: 'Done' },
        },
      },
    ],
    [
      '10009',
      {
        id: '10009',
        key: 'ENG-9',
        fields: {
          summary: 'Untracked active sprint task',
          description: 'Discovered via JQL',
          status: { id: '3', name: 'In Progress' },
          issuelinks: [],
          subtasks: [],
        },
      },
    ],
  ]);

  const confPage = {
    id: '9001',
    title: 'Billing Export Architecture PRD',
    status: 'current',
    version: { number: 5 },
    body: {
      atlas_doc_format: {
        representation: 'atlas_doc_format',
        value: JSON.stringify(makeConfluencePrdAdf()),
      },
    },
    _links: { webui: '/spaces/ENG/pages/9001' },
  };

  const confluenceAdapter = createConfluenceAdapter({
    retryDelayMs: 2,
    async requestPageAsUser(pageId) {
      if (String(pageId) !== '9001') return { status: 404, async json() { return {}; } };
      return { status: 200, async json() { return structuredClone(confPage); } };
    },
  });

  const jiraAdapter = createJiraAdapter({
    confluenceAdapter,
    retryDelayMs: 2,
    async requestIssueAsUser(idOrKey, fieldsCsv) {
      const found =
        issues.get(String(idOrKey)) ||
        Array.from(issues.values()).find(
          (i) => i.key.toUpperCase() === String(idOrKey).toUpperCase()
        );
      if (!found) return { status: 404, async json() { return {}; } };
      if (!jiraAllowed.has(found.id)) return { status: 403, async json() { return {}; } };
      const fields = {};
      for (const f of fieldsCsv.split(',')) {
        fields[f] = structuredClone(found.fields[f]);
      }
      return { status: 200, async json() { return { id: found.id, key: found.key, fields }; } };
    },
    async requestRemoteLinksAsUser(issueId) {
      if (String(issueId) === '10001') {
        return {
          status: 200,
          async json() {
            return [{ id: 1, globalId: 'appId=conf&pageId=9001' }];
          },
        };
      }
      return { status: 200, async json() { return []; } };
    },
    async searchProjectIssuesAsUser(projectKey) {
      const pfx = `${String(projectKey).toUpperCase()}-`;
      const list = Array.from(issues.values()).filter(
        (i) => i.key.startsWith(pfx) && jiraAllowed.has(i.id)
      );
      return { status: 200, async json() { return { issues: structuredClone(list) }; } };
    },
  });

  let nowMs = Date.parse('2026-12-14T06:00:00.000Z');
  const store = createCheckpointStore({ kvsClient, now: () => nowMs });
  const service = createCheckpointService({ permissionFor: async () => ({edit:true}),
    store,
    jiraAdapter,
    now: () => new Date(nowMs),
  });

  return {
    kvsMap,
    issues,
    confPage,
    jiraAllowed,
    service,
    projectResolver: createProjectResolverHandlers(service),
    mcpSuite: createMcpSuite(service),
    advanceMinutes(m) {
      nowMs += m * 60_000;
    },
    getNowMs() {
      return nowMs;
    },
  };
}

test('v3 Cross-Product AST & Hierarchy: pinpoints modified Confluence PRD section, Parent Epic status drift, and Subtask reopening with zero stored prose', async () => {
  const h = createV3Harness();
  const ctx = { principal: { accountId: 'user-alice' }, cloudId: 'site-1' };

  const cap = await h.mcpSuite.captureContextCheckpoint(
    { issueKey: 'ENG-1', slot: 'coding-agent' },
    ctx
  );
  assert.equal(cap.ok, true);
  assert.equal(cap.status, STATES.SAME);

  // Confirm ZERO Confluence prose or parent/subtask titles stored in KVS
  const rawKvs = JSON.stringify(Array.from(h.kvsMap.entries()));
  assert.ok(!rawKvs.includes('Webhook Retry Policy'));
  assert.ok(!rawKvs.includes('Exponential backoff'));
  assert.ok(!rawKvs.includes('Q4 Billing Modernization Epic'));

  // 1. Edit ONLY "Webhook Retry Policy" section inside Confluence PRD (v5 -> v6)
  h.confPage.version.number = 6;
  h.confPage.body.atlas_doc_format.value = JSON.stringify(
    makeConfluencePrdAdf('Dead-letter queue after 5 retries, max 120s.')
  );

  // 2. Cancel Parent Epic ENG-10 + reopen Subtask ENG-3
  h.issues.get('10001').fields.parent.fields.status = { id: '6', name: 'Cancelled' };
  h.issues.get('10001').fields.subtasks[0].fields.status = { id: '1', name: 'Reopened' };

  const chk = await h.mcpSuite.checkContextCheckpoint(
    { issueKey: 'ENG-1', slot: 'coding-agent' },
    ctx
  );
  assert.equal(chk.status, STATES.CHANGED);

  const confChange = chk.changes.find((c) => c.kind === 'confluence');
  assert.ok(confChange);
  assert.ok(confChange.detail.includes('v5 → v6'));
  assert.ok(
    confChange.detail.includes('Section "Webhook Retry Policy"'),
    `Expected exact Confluence section pinpoint, got: ${confChange.detail}`
  );
  assert.ok(chk.changes.some((c) => c.kind === 'parent' && c.field === 'status'));
  assert.ok(chk.changes.some((c) => c.kind === 'subtask' && c.field === 'status'));

  // 3. If subtask disappears AND caller lost permission (403) on subtask 10003 -> fail closed CANNOT_VERIFY
  h.issues.get('10001').fields.subtasks = [];
  h.jiraAllowed.delete('10003');
  const failClosed = await h.mcpSuite.checkContextCheckpoint(
    { issueKey: 'ENG-1', slot: 'coding-agent' },
    ctx
  );
  assert.equal(failClosed.status, STATES.UNKNOWN);
  assert.ok(failClosed.reasonCodes.includes(REASON_CODES.SOURCE_UNAVAILABLE));
  assert.ok(!JSON.stringify(failClosed).includes('ENG-3'));
});

test('v3 Project Drift Radar: JQL auto-discovery + one-click batch capture + cross-project key rejection', async () => {
  const h = createV3Harness();
  const makeRadarReq = (payload = {}) => ({
    context: {
      accountId: 'user-alice',
      cloudId: 'site-1',
      extension: { project: { key: 'ENG' } },
    },
    payload,
  });

  // Initial sweep before ANY checkpoint exists discovers active project issues via JQL!
  const initialSweep = await h.projectResolver.sweepProject(makeRadarReq());
  assert.equal(initialSweep.ok, true);
  assert.equal(initialSweep.summary.totalTracked, 0);
  assert.equal(initialSweep.untrackedItems.length, 5);

  // Reject cross-project key injection
  const badProj = await h.projectResolver.captureIssueFromRadar(
    makeRadarReq({ issueKey: 'HACK-1' })
  );
  assert.equal(badProj.ok, false);
  assert.equal(badProj.errorCode, REASON_CODES.INCOMPLETE_CONTEXT);

  // Batch capture untracked issues
  const batched = await h.projectResolver.batchCaptureUntracked(
    makeRadarReq({ issueKeys: ['ENG-1', 'ENG-9'] })
  );
  assert.equal(batched.ok, true);
  assert.equal(batched.batchCapturedCount, 2);
  assert.equal(batched.summary.totalTracked, 2);
  assert.equal(batched.untrackedItems.length, 3);
});

test('v3 Offline Git/CI Receipt Verifier (`cli/verify-receipt.mjs`): verifies valid Merkle proofs and blocks drifted, tampered, or stale PR receipts', async () => {
  const h = createV3Harness();
  const ctx = { principal: { accountId: 'user-alice' }, cloudId: 'site-1' };

  await h.mcpSuite.captureContextCheckpoint({ issueKey: 'ENG-1', slot: 'pre-pr' }, ctx);
  const freshReceiptRes = await h.mcpSuite.getHandoffReceipt(
    { issueKey: 'ENG-1', slot: 'pre-pr' },
    ctx
  );

  // 1. Fresh UNCHANGED receipt passes mathematical Merkle tree + inclusion proof verification
  const verified = verifyReceiptMarkdown(freshReceiptRes.prVerificationReceiptMarkdown, {
    maxAgeMinutes: 240,
    nowMs: h.getNowMs() + 15 * 60_000, // 15 mins later
  });
  assert.equal(verified.ok, true);
  assert.equal(verified.code, 'VERIFIED');
  assert.equal(verified.issueKey, 'ENG-1');
  assert.ok(verified.leafCount >= 5); // anchor + parent + subtask + blocker + confluence

  // 2. Stale receipt (> 240 mins old) is blocked by CI gate
  const staleAge = verifyReceiptMarkdown(freshReceiptRes.prVerificationReceiptMarkdown, {
    maxAgeMinutes: 240,
    nowMs: h.getNowMs() + 300 * 60_000,
  });
  assert.equal(staleAge.ok, false);
  assert.equal(staleAge.code, 'STALE_RECEIPT_AGE');

  // 3. Tampering a leaf inside the HTML receipt envelope is caught by SHA-256 Merkle verification
  const tamperedLeafMd = freshReceiptRes.prVerificationReceiptMarkdown.replace(
    'jira-dep:10002:',
    'jira-dep:99999:'
  );
  const tamperedRes = verifyReceiptMarkdown(tamperedLeafMd, { nowMs: h.getNowMs() });
  assert.equal(tamperedRes.ok, false);
  assert.equal(tamperedRes.code, 'TAMPERED_MERKLE_TREE');

  // 4. Drifted receipt (`REVIEW_REQUIRED`) fails CI gate even if attacker edits `"REVIEW_REQUIRED"` to `"UNCHANGED"`!
  h.confPage.version.number = 7;
  const driftedReceiptRes = await h.mcpSuite.getHandoffReceipt(
    { issueKey: 'ENG-1', slot: 'pre-pr' },
    ctx
  );
  const directDriftCheck = verifyReceiptMarkdown(driftedReceiptRes.prVerificationReceiptMarkdown, {
    nowMs: h.getNowMs(),
  });
  assert.equal(directDriftCheck.ok, false);
  assert.equal(directDriftCheck.code, 'CONTEXT_NOT_FRESH');

  const forgedStatusMd = driftedReceiptRes.prVerificationReceiptMarkdown.replace(
    '"status":"REVIEW_REQUIRED"',
    '"status":"UNCHANGED"'
  );
  const forgedStatusCheck = verifyReceiptMarkdown(forgedStatusMd, { nowMs: h.getNowMs() });
  assert.equal(forgedStatusCheck.ok, false);
  assert.equal(forgedStatusCheck.code, 'MERKLE_ROOT_MISMATCH');
});
