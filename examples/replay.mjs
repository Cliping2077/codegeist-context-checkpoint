// Run with Node 24 from the repository root. No account, API key or network required.
import assert from 'node:assert/strict';
import { createMultiplayerWorld } from '../tests/fixture.mjs';

const { mcp, mcpCtx, confPages } = createMultiplayerWorld();
const args = { issueKey: 'CHK-2', slot: 'coding-agent' };
const ctx = mcpCtx('acct-alice');

const initial = await mcp.captureContextCheckpoint(args, ctx);
const before = await mcp.checkContextCheckpoint(args, ctx);
const receipt = await mcp.getHandoffReceipt(args, ctx);
const receiptMarkdown = receipt.prVerificationReceiptMarkdown;
assert.ok(receiptMarkdown);
const verify = () => mcp.verifyHandoffReceipt({ issueKey: args.issueKey, receiptMarkdown }, ctx);
const originalCheck = await verify();

// The anchor issue and receipt stay unchanged. Only the linked page version changes.
const page = confPages.get('4227350');
assert.equal(page.version.number, 3);
page.version.number = 4;
const after = await mcp.checkContextCheckpoint(args, ctx);
const oldReceiptCheck = await verify();
const replacement = await mcp.captureContextCheckpoint({ ...args, confirmReplace: true }, ctx);

const result = {
  initial: initial.status,
  before: before.status,
  verified: originalCheck.verdict,
  after: after.status,
  gate: after.workflowGateVerdict,
  stale: oldReceiptCheck.verdict,
  replace: replacement.errorCode,
};
console.log(JSON.stringify(result, null, 2));
assert.deepEqual(result, {
  initial: 'UNCHANGED',
  before: 'UNCHANGED',
  verified: 'LIVE_BASELINE_MATCHED',
  after: 'REVIEW_REQUIRED',
  gate: 'NOT_EVALUATED',
  stale: 'STALE_AGAINST_LIVE_GRAPH',
  replace: 'PANEL_REVIEW_REQUIRED',
});
