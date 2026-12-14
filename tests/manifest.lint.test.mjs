import test from 'node:test';
import assert from 'node:assert/strict';
import { validateForgeManifest } from '../scripts/validate-manifest.mjs';
import * as entryHandlers from '../src/index.js';

test('Official @forge/manifest FullValidationProcessor passes manifest.yml with 0 errors and all function handlers resolve', async () => {
  const res = await validateForgeManifest();
  assert.equal(res.success, true, `Manifest errors: ${JSON.stringify(res.errors)}`);
  assert.deepEqual(res.errors, []);

  // Verify every function handler declared in manifest.yml exists as an exported function in src/index.js
  assert.equal(typeof entryHandlers.panelHandler, 'function');
  assert.equal(typeof entryHandlers.mcpHandler, 'function');
});
