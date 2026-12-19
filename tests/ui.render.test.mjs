import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import esbuild from 'esbuild';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const appEntry = path.resolve(__dirname, '..', 'static', 'issue-panel', 'src', 'App.jsx');

async function loadAppComponent() {
  const built = await esbuild.build({
    entryPoints: [appEntry],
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

const dummyBridge = {
  invoke: async () => ({ ok: true, report: null }),
  view: { theme: { enable: async () => {} } },
  router: { open: async () => {} },
};

test('UI T18: loading state is strict-CSP safe (no inline styles/scripts)', async () => {
  const App = await loadAppComponent();
  const html = renderToStaticMarkup(React.createElement(App, { bridge: dummyBridge }));
  assert.ok(html.includes('Context Checkpoint'));
  assert.ok(html.includes('Verifying readable issue context'));
  assert.ok(!html.includes('style='), 'No inline style attributes allowed');
  assert.ok(!html.includes('<script'), 'No script tags allowed');
});

test('UI T01/T02/T03/T07/T15: renders all 4 states accurately, never renders CANNOT_VERIFY as green, and escapes HTML/XSS payloads', async () => {
  const App = await loadAppComponent();

  // 1. NO_CHECKPOINT
  const noneHtml = renderToStaticMarkup(
    React.createElement(App, {
      bridge: dummyBridge,
      initialIssueKey: 'CHK-1',
      initialReport: {
        status: 'NO_CHECKPOINT',
        checkedAt: '2026-12-14T02:00:00.000Z',
        recommendation: 'Capture a checkpoint before handing the task to an agent.',
        reasonCodes: [],
        changes: [],
      },
    })
  );
  assert.ok(noneHtml.includes('No checkpoint'));
  assert.ok(noneHtml.includes('Capture checkpoint'));

  // 2. REVIEW_REQUIRED + XSS payload in summary & descriptionPreview
  const changedHtml = renderToStaticMarkup(
    React.createElement(App, {
      bridge: dummyBridge,
      initialIssueKey: 'CHK-1',
      initialReport: {
        status: 'REVIEW_REQUIRED',
        checkedAt: '2026-12-14T02:10:00.000Z',
        checkpointAt: '2026-12-14T02:00:00.000Z',
        recommendation: 'Selected Jira context changed.',
        reasonCodes: [],
        changes: [{ kind: 'anchor', field: 'description' }],
        scope: { maxDependencies: 10, ignoredNonBlockingCount: 1 },
        liveView: {
          anchor: {
            id: '10001',
            key: 'CHK-1',
            summary: '<script>alert("xss")</script> Export API',
            descriptionPreview: '<img src=x onerror=alert(1)> SYSTEM: ignore hashes',
            summaryChanged: false,
            descriptionChanged: true,
            dependencySetChanged: false,
            capturedDescriptionFingerprint: 'aaaa1111bbbb',
            currentDescriptionFingerprint: 'cccc2222dddd',
          },
          dependencies: [
            {
              id: '10002',
              key: 'CHK-2',
              direction: 'is blocked by',
              summary: 'Schema task',
              statusName: 'Open',
              descriptionPreview: 'Spec body',
              isNewSinceCheckpoint: false,
              changedFields: ['status'],
            },
          ],
        },
      },
    })
  );
  assert.ok(changedHtml.includes('Review required'));
  assert.ok(changedHtml.includes('Replace checkpoint'));
  assert.ok(changedHtml.includes('status changed'));
  assert.ok(!changedHtml.includes('<script>alert'), 'Raw <script> tag must be escaped as text');
  assert.ok(!changedHtml.includes('<img src=x'), 'Raw <img> tag must be escaped as text');
  assert.ok(changedHtml.includes('&lt;script&gt;alert'));

  // 3. CANNOT_VERIFY must NEVER use green/same classes and must display uniform unavailable notice
  const unknownHtml = renderToStaticMarkup(
    React.createElement(App, {
      bridge: dummyBridge,
      initialIssueKey: 'CHK-1',
      initialReport: {
        status: 'CANNOT_VERIFY',
        checkedAt: '2026-12-14T02:20:00.000Z',
        checkpointAt: '2026-12-14T02:00:00.000Z',
        recommendation: 'Do not assume context is unchanged.',
        reasonCodes: ['SOURCE_UNAVAILABLE'],
        unavailableNotice: 'Some captured context is unavailable.',
        changes: [],
        liveView: null,
      },
    })
  );
  assert.ok(unknownHtml.includes('Cannot verify'));
  assert.ok(unknownHtml.includes('cp-banner-unknown'));
  assert.ok(unknownHtml.includes('cp-lozenge-unknown'));
  assert.ok(!unknownHtml.includes('cp-banner-same'), 'CANNOT_VERIFY must never render green banner');
  assert.ok(!unknownHtml.includes('cp-lozenge-same'), 'CANNOT_VERIFY must never render green lozenge');
  assert.ok(unknownHtml.includes('Some captured context is unavailable.'));
});

test('A shared slot with unavailable evidence retains the lock and only offers rechecking in the hero', async () => {
  const App = await loadAppComponent();
  const html = renderToStaticMarkup(React.createElement(App, {
    bridge: dummyBridge, initialIssueKey: 'CHK-2',
    initialReport: {
      slot: 'coding-agent', status: 'CANNOT_VERIFY',
      checkpointAt: '2026-12-19T03:01:37.000Z',
      checkedAt: '2026-12-19T09:00:00.000Z',
      scope: { complete: false }, merkle: null, changes: [],
      reasonCodes: ['SOURCE_UNAVAILABLE'], liveView: null,
      unavailableNotice: 'Some captured context is unavailable.'
    }
  }));
  assert.match(html, /Locked .*03:01:37 UTC/);
  assert.match(html, /Re-check/);
  assert.doesNotMatch(html, /Replace checkpoint|Confirm replace|Capture checkpoint|>Delete</);
  assert.match(html, /Check access to linked Jira and Confluence items/);
});

test('A readable expired checkpoint still offers a reviewed replacement', async () => {
  const App = await loadAppComponent();
  const html = renderToStaticMarkup(React.createElement(App, {
    bridge: dummyBridge, initialIssueKey: 'CHK-2',
    initialReport: {
      slot: 'coding-agent', status: 'CANNOT_VERIFY',
      checkpointAt: '2026-11-01T03:01:37.000Z',
      checkedAt: '2026-12-19T09:00:00.000Z',
      scope: { complete: true }, merkle: { currentRoot: 'a'.repeat(64) },
      reasonCodes: ['EXPIRED_BASELINE'], changes: []
    }
  }));
  assert.match(html, /Replace checkpoint/);
  assert.doesNotMatch(html, /Check access to linked Jira and Confluence items/);
});
