// Grand-Prize v2.0 Full-Stack Verification Suite:
// - Structural ADF section & facet drift pinpointing (zero stored raw prose)
// - SHA-256 Merkle Tree inclusion proofs & tamper detection
// - Cross-product Confluence Cloud spec version tracking (v12 -> v13) & 403/404 fail-closed privacy
// - Multi-slot named agent baselines (`default`, `coding-agent`, `pre-pr`) & 5-slot cap
// - 4-Tool Rovo MCP suite (`capture`, `check`, `list-project`, `get-handoff-receipt`)
// - Jira Project Page (`Context Drift Radar`) sweep & restricted-issue redaction
// - Strict-CSP SSR rendering of SVG Topology & Project Drift Radar UI
import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { STATES, REASON_CODES } from '../src/core/checkpoint.mjs';
import {
  analyzeDescriptionStructure,
  diffAdfProfiles,
  extractConfluencePageIds,
} from '../src/core/adfAnalyzer.mjs';
import {
  computeMerkleTree,
  computeMerkleProof,
  verifyMerkleProof,
  buildSnapshotMerkleData,
} from '../src/core/receipt.mjs';
import { createCheckpointStore } from '../src/server/checkpointStore.mjs';
import { createConfluenceAdapter } from '../src/server/confluenceAdapter.mjs';
import { createJiraAdapter } from '../src/server/jiraAdapter.mjs';
import { createCheckpointService } from '../src/server/service.mjs';
import { createResolverHandlers } from '../src/server/resolver.mjs';
import { createProjectResolverHandlers } from '../src/server/projectResolver.mjs';
import { createMcpSuite } from '../src/server/mcp.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function makeRichAdfDoc({
  acBullet = 'Export max 10,000 rows in UTF-8 CSV.',
  taskState = 'TODO',
  codeSnippet = 'POST /v1/export',
  specUrl = 'https://acme.atlassian.net/wiki/spaces/ENG/pages/9002/Security-Spec',
} = {}) {
  return {
    version: 1,
    type: 'doc',
    content: [
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'Acceptance Criteria' }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'text', text: acBullet }],
      },
      {
        type: 'taskList',
        attrs: { localId: 'tl-1' },
        content: [
          {
            type: 'taskItem',
            attrs: { localId: 'ti-1', state: taskState },
            content: [{ type: 'text', text: 'Verify rate-limit headers' }],
          },
        ],
      },
      {
        type: 'heading',
        attrs: { level: 2 },
        content: [{ type: 'text', text: 'API Contract' }],
      },
      {
        type: 'codeBlock',
        attrs: { language: 'http' },
        content: [{ type: 'text', text: codeSnippet }],
      },
      {
        type: 'paragraph',
        content: [{ type: 'inlineCard', attrs: { url: specUrl } }],
      },
    ],
  };
}

test('v2 Core: Structural ADF analyzer pinpoints exact modified heading section, checklist, and code block without storing plaintext', () => {
  const baseAnalysis = analyzeDescriptionStructure(makeRichAdfDoc());
  const serializedProfile = JSON.stringify(baseAnalysis.profile);

  // Zero raw prose in stored profile
  assert.ok(!serializedProfile.includes('Acceptance Criteria'));
  assert.ok(!serializedProfile.includes('UTF-8 CSV'));
  assert.ok(!serializedProfile.includes('POST /v1/export'));

  // Auto-extracts Confluence pageId 9002 from inlineCard Smart Link
  const pageIds = extractConfluencePageIds({
    urls: baseAnalysis.extractedUrls,
    remoteLinks: [
      { globalId: 'appId=abc&pageId=9001', object: { url: 'https://acme.atlassian.net/wiki/pages/viewpage.action?pageId=9001' } },
    ],
  });
  assert.deepEqual(pageIds, ['9001', '9002']);

  // Mutate ONLY Acceptance Criteria text + taskItem state; API Contract section stays untouched
  const mutatedAnalysis = analyzeDescriptionStructure(
    makeRichAdfDoc({
      acBullet: 'Export max 50,000 rows in UTF-8 CSV and Parquet.',
      taskState: 'DONE',
    })
  );

  const diff = diffAdfProfiles(baseAnalysis.profile, mutatedAnalysis);
  assert.equal(diff.facetChanges.length, 1);
  assert.equal(diff.facetChanges[0].facet, 'checklist');
  assert.equal(diff.sectionDiffs.length, 1);
  assert.equal(diff.sectionDiffs[0].liveHeading, 'Acceptance Criteria');
  assert.equal(diff.sectionDiffs[0].changeType, 'section_body_modified');
});

test('v2 Core: SHA-256 Merkle Tree receipts and inclusion proofs detect any single-leaf tamper', () => {
  const leaves = [
    'anchor:10001:aaa:bbb:ccc:ddd',
    'jira-dep:10002:111:222:333',
    'confluence:9001:444:555:666',
  ];
  const tree = computeMerkleTree(leaves);
  assert.match(tree.root, /^[a-f0-9]{64}$/);

  for (let i = 0; i < leaves.length; i++) {
    const proof = computeMerkleProof(tree, i);
    assert.equal(verifyMerkleProof(leaves[i], proof, tree.root), true);
    assert.equal(verifyMerkleProof(leaves[i] + '-tampered', proof, tree.root), false);
  }
});

function createFullStackCrossProductHarness() {
  const kvsMap = new Map();
  const kvsClient = {
    rawMap: kvsMap,
    async get(k) {
      assert.ok(k.length <= 100, `KVS key length ${k.length} exceeds 100`);
      return kvsMap.has(k) ? structuredClone(kvsMap.get(k)) : undefined;
    },
    async set(k, v) {
      assert.ok(k.length <= 100, `KVS key length ${k.length} exceeds 100`);
      kvsMap.set(k, structuredClone(v));
    },
    async delete(k) {
      kvsMap.delete(k);
    },
  };

  let caller = 'user-alice';
  const jiraAllowed = new Map(); // caller -> Set<issueId>
  const confAllowed = new Map(); // caller -> Set<pageId>

  const jiraIssues = new Map([
    [
      '10001',
      {
        id: '10001',
        key: 'ENG-1',
        fields: {
          summary: 'Implement invoice export worker',
          description: makeRichAdfDoc(),
          status: { id: '3', name: 'In Progress' },
          issuelinks: [
            {
              id: 'l-1',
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
          summary: 'Ledger DB migration',
          description: 'Schema v1',
          status: { id: '10000', name: 'Done' },
        },
      },
    ],
    [
      '10005',
      {
        id: '10005',
        key: 'ENG-5',
        fields: {
          summary: 'Audit webhook signature',
          description: 'HMAC-SHA256 verification',
          status: { id: '3', name: 'In Progress' },
          issuelinks: [],
        },
      },
    ],
  ]);

  const remoteLinksByIssue = new Map([
    [
      '10001',
      [
        {
          id: 501,
          globalId: 'appId=conf&pageId=9001',
          object: { url: 'https://acme.atlassian.net/wiki/spaces/ENG/pages/9001/Payment-PRD' },
        },
      ],
    ],
  ]);

  const confluencePages = new Map([
    [
      '9001',
      {
        id: '9001',
        title: 'Payment Export PRD',
        status: 'current',
        version: { number: 12 },
        body: {atlas_doc_format:{value:{type:'doc',version:1,content:[]}}}, _links: { webui: '/spaces/ENG/pages/9001/Payment-PRD' },
      },
    ],
    [
      '9002',
      {
        id: '9002',
        title: 'Security Redaction Specification',
        status: 'current',
        version: { number: 4 },
        body: {atlas_doc_format:{value:{type:'doc',version:1,content:[]}}}, _links: { webui: '/spaces/ENG/pages/9002/Security-Spec' },
      },
    ],
  ]);

  const confluenceAdapter = createConfluenceAdapter({
    retryDelayMs: 5,
    async requestPageAsUser(pageId) {
      const allowed = confAllowed.get(caller);
      if (allowed && !allowed.has(String(pageId))) {
        return { status: 403, async json() { return { message: 'Forbidden' }; } };
      }
      const pg = confluencePages.get(String(pageId));
      if (!pg) return { status: 404, async json() { return { message: 'Not Found' }; } };
      return { status: 200, async json() { return structuredClone(pg); } };
    },
  });

  const jiraAdapter = createJiraAdapter({
    confluenceAdapter,
    retryDelayMs: 5,
    async requestIssueAsUser(idOrKey, fieldsCsv) {
      const found =
        jiraIssues.get(String(idOrKey)) ||
        Array.from(jiraIssues.values()).find(
          (i) => i.key.toUpperCase() === String(idOrKey).toUpperCase()
        );
      if (!found) return { status: 404, async json() { return {}; } };
      const allowed = jiraAllowed.get(caller);
      if (allowed && !allowed.has(found.id)) {
        return { status: 403, async json() { return {}; } };
      }
      const fields = {};
      for (const f of fieldsCsv.split(',')) fields[f] = structuredClone(found.fields[f]);
      return { status: 200, async json() { return { id: found.id, key: found.key, fields }; } };
    },
    async requestRemoteLinksAsUser(issueId) {
      return {
        status: 200,
        async json() {
          return structuredClone(remoteLinksByIssue.get(String(issueId)) || []);
        },
      };
    },
  });

  const store = createCheckpointStore({ kvsClient });
  const service = createCheckpointService({ permissionFor: async () => ({edit:true}), store, jiraAdapter });
  const panelResolver = createResolverHandlers(service);
  const projectResolver = createProjectResolverHandlers(service);
  const mcpSuite = createMcpSuite(service);

  return {
    kvsMap,
    jiraIssues,
    confluencePages,
    jiraAllowed,
    confAllowed,
    setCaller(c) {
      caller = c;
    },
    panelResolver,
    projectResolver,
    mcpSuite,
  };
}

test('v2 Cross-Product E2E: Confluence spec version bump (v12 -> v13) triggers REVIEW_REQUIRED, and Confluence 403 fails closed with zero leakage', async () => {
  const h = createFullStackCrossProductHarness();
  const ctx = { principal: { accountId: 'user-alice' }, cloudId: 'site-1' };

  // Coding Agent captures its own named baseline via Rovo MCP (`slot: "coding-agent"`)
  const cap = await h.mcpSuite.captureContextCheckpoint(
    { issueKey: 'ENG-1', slot: 'coding-agent' },
    ctx
  );
  assert.equal(cap.ok, true);
  assert.equal(cap.status, STATES.SAME);
  assert.equal(cap.slot, 'coding-agent');
  assert.equal(cap.scope.readableConfluenceCount, 2);
  assert.match(cap.receiptId, /^CCP-V[23]-[A-F0-9]{12}$/);

  // Verify zero plaintext Confluence titles or Jira summaries exist anywhere in KVS (including Project Index!)
  const allKvsJson = JSON.stringify(Array.from(h.kvsMap.entries()));
  assert.ok(!allKvsJson.includes('Payment Export PRD'));
  assert.ok(!allKvsJson.includes('Security Redaction Specification'));
  assert.ok(!allKvsJson.includes('Implement invoice export worker'));
  assert.ok(!allKvsJson.includes('user-alice'));

  // PM edits Confluence PRD 9001 from v12 -> v13 while Jira ticket ENG-1 is untouched!
  h.confluencePages.get('9001').version.number = 13;

  const chk = await h.mcpSuite.checkContextCheckpoint(
    { issueKey: 'ENG-1', slot: 'coding-agent' },
    ctx
  );
  assert.equal(chk.status, STATES.CHANGED);
  assert.deepEqual(chk.changes, [
    {
      kind: 'confluence',
      field: 'version',
      sourceKey: 'Confluence: Payment Export PRD',
      detail: 'v12 → v13',
    },
  ]);

  // Meanwhile `default` slot on ENG-1 was never captured -> independent slot isolation!
  const defaultSlotChk = await h.mcpSuite.checkContextCheckpoint(
    { issueKey: 'ENG-1', slot: 'default' },
    ctx
  );
  assert.equal(defaultSlotChk.status, STATES.NONE);

  // Generate PR Verification Receipt via MCP
  const receiptRes = await h.mcpSuite.getHandoffReceipt(
    { issueKey: 'ENG-1', slot: 'coding-agent' },
    ctx
  );
  assert.equal(receiptRes.ok, true);
  assert.ok(receiptRes.prVerificationReceiptMarkdown.includes('DRIFT DETECTED'));
  assert.ok(receiptRes.prVerificationReceiptMarkdown.includes('v12 → v13'));

  // Revoke Alice's permission on Confluence page 9002 -> must fail closed to CANNOT_VERIFY without leaking 9002
  h.confAllowed.set('user-alice', new Set(['9001']));
  const revokedConf = await h.mcpSuite.checkContextCheckpoint(
    { issueKey: 'ENG-1', slot: 'coding-agent' },
    ctx
  );
  assert.equal(revokedConf.status, STATES.UNKNOWN);
  assert.ok(revokedConf.reasonCodes.includes(REASON_CODES.CONFLUENCE_SOURCE_UNAVAILABLE));
  assert.ok(!JSON.stringify(revokedConf).includes('9002'));
  assert.ok(!JSON.stringify(revokedConf).includes('Security Redaction'));
});

test('v2 Project Drift Radar & Multi-Slot Cap: sweeps active project issues and redacts restricted anchors', async () => {
  const h = createFullStackCrossProductHarness();
  const ctx = { principal: { accountId: 'user-alice' }, cloudId: 'site-1' };

  // Capture ENG-1 (`coding-agent`) and ENG-5 (`pre-pr`)
  await h.mcpSuite.captureContextCheckpoint({ issueKey: 'ENG-1', slot: 'coding-agent' }, ctx);
  await h.mcpSuite.captureContextCheckpoint({ issueKey: 'ENG-5', slot: 'pre-pr' }, ctx);

  // Mutate ENG-1 ADF "Acceptance Criteria" section
  h.jiraIssues.get('10001').fields.description = makeRichAdfDoc({
    acBullet: 'Changed requirement: Parquet streaming export',
  });

  // Sweep via `jira:projectPage` resolver
  const radar = await h.projectResolver.sweepProject({
    context: {
      accountId: 'user-alice',
      cloudId: 'site-1',
      extension: { project: { key: 'ENG' } },
    },
    payload: {},
  });

  assert.equal(radar.ok, true);
  assert.equal(radar.summary.totalTracked, 2);
  assert.equal(radar.summary.unchangedCount, 1);
  assert.equal(radar.summary.reviewRequiredCount, 1);
  assert.equal(radar.summary.freshnessRatePercent, 50);
  const eng1Row = radar.items.find((i) => i.issueKey === 'ENG-1');
  assert.deepEqual(eng1Row.structuralSectionChanges, ['Acceptance Criteria']);

  // Now revoke Alice's Jira browse permission on ENG-5 -> Project Radar must redact ENG-5 key & summary!
  h.jiraAllowed.set('user-alice', new Set(['10001', '10002']));
  const radarAfterRevoke = await h.mcpSuite.listProjectCheckpoints(
    { projectKey: 'ENG' },
    ctx
  );
  assert.equal(radarAfterRevoke.summary.cannotVerifyCount, 0);
  assert.ok(radarAfterRevoke.items.every(it=>it.issueKey));
  const serializedRadar = JSON.stringify(radarAfterRevoke);
  assert.ok(!serializedRadar.includes('ENG-5'), 'Must not leak revoked issueKey from Project Index');
  assert.ok(!serializedRadar.includes('Audit webhook signature'), 'Must not leak revoked summary');

  // Verify 5-slot cap on ENG-1
  for (const s of ['slot-2', 'slot-3', 'slot-4', 'slot-5']) {
    const r = await h.mcpSuite.captureContextCheckpoint({ issueKey: 'ENG-1', slot: s }, ctx);
    assert.equal(r.ok, true);
  }
  const sixth = await h.mcpSuite.captureContextCheckpoint({ issueKey: 'ENG-1', slot: 'slot-6' }, ctx);
  assert.equal(sixth.ok, false);
  assert.equal(sixth.errorCode, 'SLOT_LIMIT_EXCEEDED');
});

async function loadComponentForSsr(entryRelPath) {
  const fullPath = path.resolve(__dirname, '..', entryRelPath);
  const built = await esbuild.build({
    entryPoints: [fullPath],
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
  new Function('require', 'module', 'exports', built.outputFiles[0].text)(
    customRequire,
    mod,
    mod.exports
  );
  return mod.exports.default || mod.exports;
}

test('v2 UI SSR: Project Drift Radar (`ProjectApp.jsx`) renders strict-CSP safe KPIs/rows and escapes XSS payloads', async () => {
  const ProjectApp = await loadComponentForSsr('static/project-radar/src/ProjectApp.jsx');
  const html = renderToStaticMarkup(
    React.createElement(ProjectApp, {
      initialData: {
        ok: true,
        summary: {
          projectKey: 'ENG',
          sweptAt: '2026-12-14T04:00:00.000Z',
          totalTracked: 2,
          unchangedCount: 1,
          reviewRequiredCount: 1,
          cannotVerifyCount: 0,
          freshnessRatePercent: 50,
        },
        items: [
          {
            issueKey: 'ENG-1',
            summary: '<script>alert("radar-xss")</script> Invoice export',
            statusName: 'In Progress',
            slot: 'coding-agent',
            capturedAt: '2026-12-14T03:00:00.000Z',
            status: 'REVIEW_REQUIRED',
            blockingCount: 1,
            confluenceCount: 2,
            changes: [{ sourceKey: 'Confluence: PRD', detail: 'v12 → v13', field: 'version' }],
            structuralSectionChanges: ['Acceptance Criteria'],
            reasonCodes: [],
            receiptId: 'CCP-V2-ABCDEF123456',
          },
        ],
        markdownReport: '## Report',
      },
    })
  );

  assert.ok(html.includes('Context Drift Radar'));
  assert.ok(html.includes('Project: ENG'));
  assert.ok(html.includes('v12 → v13'));
  assert.ok(html.includes('CCP-V2-ABCDEF123456'));
  assert.ok(!html.includes('style='), 'Zero inline style attributes allowed under strict Forge CSP');
  assert.ok(!html.includes('<script>alert'), 'XSS payload must be escaped');
  assert.ok(html.includes('&lt;script&gt;alert'));
});
