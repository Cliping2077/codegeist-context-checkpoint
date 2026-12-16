import test from 'node:test';
import assert from 'node:assert/strict';
import { validateForgeManifest } from '../scripts/validate-manifest.mjs';
import * as entryHandlers from '../src/index.js';

test('Official @forge/manifest FullValidationProcessor passes 7-module v5.0 manifest.yml with 0 errors and all 9 function handlers resolve', async () => {
  const res = await validateForgeManifest();
  assert.equal(res.success, true, `Manifest errors: ${JSON.stringify(res.errors)}`);
  assert.deepEqual(res.errors, []);

  for (const fnName of [
    'panelHandler',
    'projectHandler',
    'workflowValidatorHandler',
    'confluenceHandler',
    'confluenceBylinePropsHandler',
    'mcpCaptureHandler',
    'mcpCheckHandler',
    'mcpListProjectHandler',
    'mcpReceiptHandler',
  ]) {
    assert.equal(typeof entryHandlers[fnName], 'function', `Missing handler export: ${fnName}`);
  }
});
