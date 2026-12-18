import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import {
  createCheckpointStore,
  buildConfluenceIndexKey,
  buildSiteConfluenceIndexKey,
  buildCheckpointKey,
  buildProjectIndexKey,
  computeOwnerHash,
  canonicalizeInstallScope,
} from '../src/server/checkpointStore.mjs';
import { extractTrustedMcpPrincipal } from '../src/server/mcp.mjs';
import { extractTrustedPanelContext } from '../src/server/resolver.mjs';
import { extractTrustedProjectContext } from '../src/server/projectResolver.mjs';
import { extractTrustedValidatorContext } from '../src/server/workflowValidator.mjs';
import { buildAgentRecoveryDeltaBrief } from '../src/core/receipt.mjs';
import { createCheckpointService } from '../src/server/service.mjs';
import {
  extractTrustedConfluenceContext,
  createConfluenceHandlers,
} from '../src/server/confluenceResolver.mjs';
import { STATES, REASON_CODES } from '../src/core/checkpoint.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function createMemoryKvs() {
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

async function loadJsxComponent(entryPath) {
  const built = await esbuild.build({
    entryPoints: [entryPath],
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

function makeBidirectionalJiraEnv() {
  const state = {
    confVersion: 1,
    confBody: '## Overview\nExport pipeline.\n\n## Webhook Retry Policy\nSimple 3x retry.\n',
    jiraReadable: true,
  };
  const jiraAdapter = {
    async loadLiveContext(targetRef) {
      if (!state.jiraReadable) {
        return { ok: false, reasonCode: REASON_CODES.ANCHOR_UNAVAILABLE };
      }
      if (targetRef !== '66401' && targetRef !== 'CHK-2') {
        return { ok: false, reasonCode: REASON_CODES.ANCHOR_UNAVAILABLE };
      }
      return {
        ok: true,
        verifiedRemovedIds: [],
        verifiedRemovedConfluenceIds: [],
        contextInput: {
          complete: true,
          id: '66401',
          summary: 'Implement batch invoice CSV export worker',
          description: '## Acceptance Criteria\nUTF-8 CSV max 10k rows\n',
          parent: null,
          subtasks: [],
          dependencies: [],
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
            id: '66401',
            key: 'CHK-2',
            projectKey: 'CHK',
            summary: 'Implement batch invoice CSV export worker',
            statusName: 'In Progress',
            descriptionPreview: 'Acceptance Criteria',
            adfSections: [{ headingText: 'Acceptance Criteria', level: 2 }],
            ignoredNonBlockingCount: 0,
          },
          parent: null,
          subtasks: [],
          dependencies: [],
          confluencePages: [
            {
              id: '4227350',
              title: 'Invoice Export Architecture PRD',
              status: 'current',
              versionNumber: state.confVersion,
              webui: '/spaces/ENGS/pages/4227350',
              adfSectionCount: 2,
            },
          ],
        },
      };
    },
  };
  return { state, jiraAdapter };
}

test('v5.0 Bidirectional Confluence Reverse-Impact Index maintains zero plaintext and detects v1 -> v2 drift & fail-closed revocation', async () => {
  const kvs = createMemoryKvs();
  const store = createCheckpointStore({ kvsClient: kvs });
  const { state, jiraAdapter } = makeBidirectionalJiraEnv();
  const service = createCheckpointService({ store, jiraAdapter });
  const handlers = createConfluenceHandlers(service);

  const cloudId = '0d6e5aa0-5634-446c-9bb7-d368206a8d6c';
  const accountId = '712020:alice-engineer';
  const principal = { accountId, installScope: cloudId };

  // 0. Before capture -> 0 locks
  const emptyDyn = await handlers.getDynamicProperties(
    { extension: { content: { id: '4227350' } } },
    {
      principal: { accountId },
      installContext: `ari:cloud:confluence::site/${cloudId}`,
    }
  );
  assert.match(emptyDyn.title, /0 Locks/);

  // 1. Capture Jira checkpoint linking Confluence page 4227350 (v1)
  const cap = await service.captureCheckpoint({
    principal,
    trustedAnchorId: '66401',
    slot: 'coding-agent',
  });
  assert.equal(cap.ok, true);

  // Verify KVS reverse index stores ZERO plaintext titles/summaries/accountIds
  const cKey = buildSiteConfluenceIndexKey({ installScope: cloudId, pageId: '4227350' });
  assert.ok(cKey.length <= 100, 'Confluence reverse index KVS key must stay <= 100 chars (Forge KVS limit)');
  const rawIndexJson = JSON.stringify(kvs.rawMap.get(cKey));
  assert.equal(rawIndexJson.includes('Invoice Export'), false, 'Zero plaintext title in KVS');
  assert.equal(rawIndexJson.includes('alice-engineer'), false, 'Zero plaintext accountId in KVS');
  assert.equal(rawIndexJson.includes('66401'), true);

  // 2. Confluence Byline dynamicProperties shows 1 active fresh lock
  const freshDyn = await handlers.getDynamicProperties(
    { extension: { content: { id: '4227350' } } },
    {
      principal: { accountId },
      installContext: `ari:cloud:confluence::site/${cloudId}`,
    }
  );
  assert.equal(freshDyn.title, 'Context Checkpoint · 1 Agent Lock');

  // 3. PM edits Confluence PRD section "Webhook Retry Policy" & publishes v2 -> Byline flips to Drift Alert!
  state.confVersion = 2;
  state.confBody =
    '## Overview\nExport pipeline.\n\n## Webhook Retry Policy\nExponential backoff 5x + DLQ.\n';

  const driftDyn = await handlers.getDynamicProperties(
    { extension: { content: { id: '4227350' } } },
    {
      principal: { accountId },
      installContext: `ari:cloud:confluence::site/${cloudId}`,
    }
  );
  assert.equal(driftDyn.title, 'Context Checkpoint · 1 Lock (1 Drift!)');

  const impact = await handlers.getPageImpact({
    context: {
      accountId,
      cloudId,
      extension: { content: { id: '4227350' } },
    },
  });
  assert.equal(impact.ok, true);
  assert.equal(impact.summary.activeLocksCount, 1);
  assert.equal(impact.summary.driftedCount, 1);
  assert.equal(impact.summary.workflowGatesBlockedCount, 1);
  assert.equal(impact.items[0].issueKey, 'CHK-2');
  assert.equal(impact.items[0].capturedVersionNumber, 1);
  assert.equal(impact.items[0].liveVersionNumber, 2);
  assert.deepEqual(impact.items[0].driftedSections, ['Webhook Retry Policy']);

  // 4. Revoke Jira access -> Confluence Byline fails closed without leaking CHK-2 key or summary
  state.jiraReadable = false;
  const failClosed = await handlers.getPageImpact({
    context: {
      accountId,
      cloudId,
      extension: { content: { id: '4227350' } },
    },
  });
  assert.equal(failClosed.summary.cannotVerifyCount, 1);
  assert.equal(failClosed.items[0].issueKey, null);
  assert.equal(failClosed.items[0].status, STATES.UNKNOWN);
  assert.match(failClosed.items[0].summary, /Restricted Jira work item/);

  // 5. Delete Jira checkpoint -> reverse Confluence index automatically cleaned up
  state.jiraReadable = true;
  await service.deleteCheckpoint({
    principal,
    trustedAnchorId: '66401',
    slot: 'coding-agent',
  });
  assert.equal(kvs.rawMap.get(cKey), undefined, 'Deleted checkpoint must clean reverse Confluence index');
});

test('v5.0 extractTrustedConfluenceContext normalizes Confluence site ARI UUID cleanly', () => {
  const res = extractTrustedConfluenceContext(
    { extension: { content: { id: 4227350 }, space: { key: 'ENGS' } } },
    {
      principal: { accountId: '712020:user-1' },
      installContext: 'ari:cloud:confluence::site/0d6e5aa0-5634-446c-9bb7-d368206a8d6c',
    }
  );
  assert.equal(res.ok, true);
  assert.equal(res.principal.installScope, '0d6e5aa0-5634-446c-9bb7-d368206a8d6c');
  assert.equal(res.pageId, '4227350');
});

test('v5.0.1 Cross-module installScope canonicalization guarantees identical KVS keys across Rovo/MCP, Jira Panel, Workflow Gate, Project Radar & Confluence Byline', () => {
  const uuid = '0d6e5aa0-5634-446c-9bb7-d368206a8d6c';
  const accountId = '712020:user-1';
  const jiraAri = `ari:cloud:jira::site/${uuid}`;
  const confAri = `ari:cloud:confluence::site/${uuid}`;

  assert.equal(canonicalizeInstallScope(jiraAri), uuid);
  assert.equal(canonicalizeInstallScope(confAri), uuid);
  assert.equal(canonicalizeInstallScope(uuid.toUpperCase()), uuid);

  // All 5 Forge modules must produce identical principal.installScope and identical KVS partition keys
  const mcpP = extractTrustedMcpPrincipal({}, { principal: { accountId }, installContext: jiraAri });
  const panelP = extractTrustedPanelContext({
    context: { accountId, installContext: jiraAri, extension: { issue: { id: '10002', key: 'CHK-2' } } },
  });
  const radarP = extractTrustedProjectContext({
    context: { accountId, cloudId: uuid, extension: { project: { key: 'CHK' } } },
  });
  const gateP = extractTrustedValidatorContext(
    { issue: { id: '10002', key: 'CHK-2' } },
    { accountId, installContext: jiraAri }
  );
  const confP = extractTrustedConfluenceContext(
    { extension: { content: { id: '4227350' } } },
    { principal: { accountId }, installContext: confAri }
  );

  for (const p of [mcpP, panelP, radarP, gateP, confP]) {
    assert.equal(p.ok, true);
    assert.equal(p.principal.installScope, uuid);
  }

  assert.equal(computeOwnerHash(jiraAri, accountId), computeOwnerHash(confAri, accountId));
  assert.equal(
    buildCheckpointKey({ installScope: jiraAri, accountId, anchorId: '10002', slot: 'default' }),
    buildCheckpointKey({ installScope: uuid, accountId, anchorId: '10002', slot: 'default' })
  );
  assert.equal(
    buildProjectIndexKey({ installScope: jiraAri, accountId, projectKey: 'CHK' }),
    buildProjectIndexKey({ installScope: uuid, accountId, projectKey: 'CHK' })
  );
  assert.equal(
    buildConfluenceIndexKey({ installScope: jiraAri, accountId, pageId: '4227350' }),
    buildConfluenceIndexKey({ installScope: confAri, accountId, pageId: '4227350' })
  );
});

test('v5.0 ConfluenceApp & upgraded Issue/Radar Flagship UIs pass strict CSP (zero inline style=) and XSS escaping', async () => {
  const ConfluenceApp = await loadJsxComponent(
    path.join(ROOT, 'static', 'confluence-byline', 'src', 'ConfluenceApp.jsx')
  );
  const dummyBridge = {
    invoke: async () => ({ ok: true }),
    view: { theme: { enable: async () => {} } },
    router: { open: async () => {} },
  };
  const html = renderToStaticMarkup(
    React.createElement(ConfluenceApp, {
      bridge: dummyBridge,
      initialImpact: {
        ok: true,
        checkedAt: '2026-12-16T12:00:00.000Z',
        pageId: '4227350',
        summary: {
          activeLocksCount: 1,
          freshCount: 0,
          driftedCount: 1,
          cannotVerifyCount: 0,
          workflowGatesBlockedCount: 1,
        },
        items: [
          {
            issueKey: 'CHK-2',
            summary: '<script>alert("xss")</script> Export worker',
            statusName: 'In Progress',
            slot: 'coding-agent',
            status: 'REVIEW_REQUIRED',
            capturedAt: '2026-12-16T09:00:00.000Z',
            capturedVersionNumber: 1,
            liveVersionNumber: 2,
            driftedSections: ['Webhook Retry Policy'],
            workflowGateBlocked: true,
            receiptId: 'CCP-V3-7D9274C0477A',
          },
        ],
      },
    })
  );

  assert.ok(html.includes('Blast-Radius Alert'));
  assert.ok(html.includes('CHK-2'));
  assert.ok(html.includes('Pinned v1 → Live v2'));
  assert.ok(html.includes('Webhook Retry Policy'));
  assert.ok(!html.includes('style='), 'ConfluenceApp must contain zero inline styles');
  assert.ok(!html.includes('<script>alert'), 'XSS payload must be safely escaped');
});

test('v6.0 buildAgentRecoveryDeltaBrief generates incremental agent re-alignment contract on drift and stays null when fresh', () => {
  const freshBrief = buildAgentRecoveryDeltaBrief({
    issueKey: 'CHK-2',
    slot: 'coding-agent',
    report: { status: 'UNCHANGED', changes: [] },
  });
  assert.equal(freshBrief, null);

  const driftBrief = buildAgentRecoveryDeltaBrief({
    issueKey: 'CHK-2',
    slot: 'coding-agent',
    report: {
      status: 'REVIEW_REQUIRED',
      structuralDiff: {
        sectionDiffs: [{ changeType: 'section_body_modified', liveHeading: 'Acceptance Criteria' }],
        facetChanges: [{ facet: 'checklist', label: 'Task checklist modified (2/3 done)' }],
      },
      changes: [
        { kind: 'dependency', field: 'status', sourceKey: 'CHK-1' },
        { kind: 'confluence', field: 'version', sourceId: '4227350', sourceKey: 'Confluence: Invoice Export Architecture PRD', detail: 'v3 -> v4' },
      ],
    },
    baselineMerkle: { merkleRoot: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa' },
    currentMerkle: { merkleRoot: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb' },
  });
  assert.match(driftBrief, /Incremental Recovery Delta \(CHK-2\)/);
  assert.match(driftBrief, /Acceptance Criteria/);
  assert.match(driftBrief, /CHK-1/);
  assert.match(driftBrief, /v3 -> v4/);
});

test('v6.0 Upgraded Apple/Linear App.jsx renders Copy Recovery Delta on drift, hides raw hashes by default, and stays strict-CSP safe', async () => {
  const App = await loadJsxComponent(path.join(ROOT, 'static', 'issue-panel', 'src', 'App.jsx'));
  const dummyBridge = {
    invoke: async () => ({ ok: true }),
    view: { theme: { enable: async () => {} } },
    router: { open: async () => {} },
  };
  const html = renderToStaticMarkup(
    React.createElement(App, {
      bridge: dummyBridge,
      initialIssueKey: 'CHK-2',
      initialReport: {
        status: 'REVIEW_REQUIRED',
        slot: 'coding-agent',
        checkedAt: '2026-12-17T00:00:00.000Z',
        checkpointAt: '2026-12-16T23:00:00.000Z',
        recommendation: 'Review the drifted sections before continuing.',
        scope: { anchorId: '10002', anchorKey: 'CHK-2', adfSectionCount: 2, readableBlockingCount: 1, readableConfluenceCount: 1 },
        changes: [{ kind: 'confluence', field: 'version', sourceId: '4227350', detail: 'v3 -> v4' }],
        reasonCodes: [],
        artifacts: { recoveryDeltaBrief: '# Incremental Recovery Delta (CHK-2)' },
        liveView: {
          anchor: {
            id: '10002',
            key: 'CHK-2',
            summary: 'Implement batch invoice CSV export worker',
            adfSections: [{ ordinal: 0, level: 2, headingText: 'Acceptance Criteria' }],
            capturedSummaryFingerprint: 'abcdef123456',
            currentSummaryFingerprint: 'abcdef123456',
          },
          dependencies: [],
          confluencePages: [{ id: '4227350', title: 'Invoice Export Architecture PRD', versionNumber: 4, changedBadges: ['v3 -> v4'] }],
        },
      },
    })
  );
  assert.match(html, /Copy Recovery Delta/);
  assert.match(html, /Workflow Gate: Blocked/);
  assert.equal(html.includes('SHA-256: abcdef123456'), false, 'Raw hashes must be hidden by default for clean UI');
  assert.equal(html.includes('style='), false, 'App.jsx must maintain strict CSP zero inline style=');
});
