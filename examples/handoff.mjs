// Node 24. Run from the repository root with node examples/handoff.mjs.
// The fixture provides synthetic identities, Jira and Confluence data, and in-memory storage.
import assert from 'node:assert/strict';
import { createMultiplayerWorld } from '../tests/fixture.mjs';
import { createWorkflowValidatorHandler } from '../src/server/workflowValidator.mjs';

const alice = 'acct-alice';
const bob = 'acct-bob';
const editors = new Set([alice, bob]);
let actor;
const world = createMultiplayerWorld(async () => ({ edit: editors.has(actor) }));
const validate = createWorkflowValidatorHandler(world.service);
const issue = { id: '20002', key: 'CHK-2' };
const coding = 'coding-agent';
const review = 'pre-pr';
const page = world.confPages.get('4227350');
const rows = [];

// Keep the fixture's REST identity and the caller's trusted context aligned.
// All calls are sequential because this fixture models one active caller at a time.
function as(who) {
  actor = who;
  world.setActor(who);
  return world.mcpCtx(who);
}
const scope = (who, slot) => {
  as(who);
  return { principal: world.principal(who), trustedAnchorId: issue.id, slot };
};
const check = (who, slot) =>
  world.mcp.checkContextCheckpoint({ issueKey: issue.key, slot }, as(who));
async function verify(who, receiptMarkdown) {
  const result = await world.mcp.verifyHandoffReceipt(
    { issueKey: issue.key, slot: coding, receiptMarkdown }, as(who)
  );
  assert.equal(result.verified, result.verdict === 'LIVE_BASELINE_MATCHED');
  return result;
}
const transition = (who, modifiedFields = {}) =>
  validate({ issue, modifiedFields }, as(who));

// Use the service contract called by the issue panel with both reviewed values.
const inspect = (who, slot) => world.service.checkContext(scope(who, slot));
const confirm = (who, slot, report) => world.service.captureCheckpoint({
  ...scope(who, slot),
  actorSource: 'UI',
  requireReview: true,
  confirmReplace: true,
  expectedCapture: report.checkpointAt,
  expectedLiveRoot: report.merkle.currentRoot,
});

async function receipt(who) {
  const result = await world.mcp.getHandoffReceipt({ issueKey: issue.key, slot: coding }, as(who));
  assert.ok(result.prVerificationReceiptMarkdown);
  return result.prVerificationReceiptMarkdown;
}

function observe(step, actual, expected) {
  assert.deepEqual(actual, expected, step);
  rows.push({ step, ...actual });
}

const draft = await world.service.captureCheckpoint(scope(alice, 'default'));
assert.equal(draft.report.scopeMode, 'personal');
const privateOnly = await transition(alice);
assert.match(privateOnly.errorMessage, /NO_CHECKPOINT/);
observe('Private draft only', {
  alice: draft.report.status,
  bob: (await check(bob, 'default')).status,
  transition: privateOnly.result,
}, { alice: 'UNCHANGED', bob: 'NO_CHECKPOINT', transition: false });

for (const [who, slot] of [[alice, coding], [bob, review]]) {
  const captured = await world.mcp.captureContextCheckpoint({ issueKey: issue.key, slot }, as(who));
  assert.equal(captured.ok, true);
  assert.equal(captured.status, 'UNCHANGED');
}
const first = await receipt(alice);
observe('Alice and Bob capture v3', {
  receipt: (await verify(bob, first)).verdict,
  transition: (await transition(bob)).result,
}, { receipt: 'LIVE_BASELINE_MATCHED', transition: true });

assert.equal(page.version.number, 3);
page.version.number = 4;
const opened = await inspect(alice, coding);
assert.equal(opened.status, 'REVIEW_REQUIRED');
const agent = await world.mcp.captureContextCheckpoint(
  { issueKey: issue.key, slot: coding, confirmReplace: true }, as(alice)
);
assert.equal(agent.ok, false);
observe('Linked page changes to v4', {
  receipt: (await verify(bob, first)).verdict,
  replaceViaMcp: agent.errorCode,
  transition: (await transition(bob)).result,
}, { receipt: 'STALE_AGAINST_LIVE_GRAPH', replaceViaMcp: 'PANEL_REVIEW_REQUIRED', transition: false });

page.version.number = 5;
const stale = await confirm(alice, coding, opened);
assert.equal(stale.ok, false);
const latest = await inspect(alice, coding);
assert.notEqual(latest.merkle.currentRoot, opened.merkle.currentRoot);
observe('Page changes again during approval', {
  oldConfirmation: stale.errorCode,
  capturePreserved: latest.checkpointAt === opened.checkpointAt &&
    latest.merkle.baselineRoot === opened.merkle.baselineRoot,
}, { oldConfirmation: 'RECHECK', capturePreserved: true });

const otherEditor = await confirm(bob, coding, await inspect(bob, coding));
editors.delete(alice);
const lostEdit = await confirm(alice, coding, latest);
assert.equal(otherEditor.ok, false);
assert.equal(lostEdit.ok, false);
observe('Both replacement attempts fail', {
  otherEditor: otherEditor.errorCode,
  ownerWithoutEdit: lostEdit.errorCode,
}, { otherEditor: 'REVIEW_OR_ACCESS_REQUIRED', ownerWithoutEdit: 'REVIEW_OR_ACCESS_REQUIRED' });

editors.add(alice);
assert.equal((await confirm(alice, coding, await inspect(alice, coding))).ok, true);
const current = await receipt(alice);
const single = await check(bob, coding);
const blocked = await verify(bob, current);
const gate = await transition(bob);
assert.match(gate.errorMessage, /REVIEW_REQUIRED.*"pre-pr"/);
observe('Alice updates coding-agent only', {
  slot: single.status,
  workflowInSlotCheck: single.workflowGateVerdict,
  receipt: blocked.verdict,
  blockingSlot: blocked.blockingSlot,
  transition: gate.result,
}, {
  slot: 'UNCHANGED', workflowInSlotCheck: 'NOT_EVALUATED',
  receipt: 'ACTIVE_TEAM_LOCK_DRIFTED', blockingSlot: 'pre-pr', transition: false,
});

assert.equal((await confirm(bob, review, await inspect(bob, review))).ok, true);
observe('Bob updates pre-pr too', {
  receipt: (await verify(bob, current)).verdict,
  oldReceipt: (await verify(bob, first)).verdict,
  privateDraft: (await check(alice, 'default')).status,
  transition: (await transition(alice)).result,
}, {
  receipt: 'LIVE_BASELINE_MATCHED', oldReceipt: 'STALE_AGAINST_LIVE_GRAPH',
  privateDraft: 'REVIEW_REQUIRED', transition: true,
});

// The restricted reviewer has a different simulated identity and no access to CHK-2.
const eve = 'acct-eve';
as(eve);
const impact = await world.service.inspectConfluenceImpact({
  principal: world.principal(eve), pageId: page.id,
});
assert.deepEqual(impact.items, []);
assert.ok(!JSON.stringify(impact).includes(issue.key));
assert.ok(!JSON.stringify(impact).includes(world.issues.get(issue.id).fields.summary));
observe('Eve cannot read the issue', {
  visibleItems: impact.items.length,
  receipt: (await verify(eve, current)).verdict,
  transition: (await transition(eve)).result,
}, { visibleItems: 0, receipt: 'CANNOT_VERIFY_LIVE_GRAPH', transition: false });

// Isolate a missing source from a changed source. No content changes below.
world.setRemoteLinkStatus(403);
const denied = await transition(bob);
assert.match(denied.errorMessage, /CANNOT_VERIFY/);
observe('Jira remote links return 403', {
  receipt: (await verify(bob, current)).verdict,
  transition: denied.result,
}, { receipt: 'CANNOT_VERIFY_LIVE_GRAPH', transition: false });

world.setRemoteLinkStatus(200);
const pending = await transition(bob, { summary: 'Unreviewed edit' });
assert.match(pending.errorMessage, /REVIEW_REQUIRED/);
observe('Read restored, same receipt', {
  receipt: (await verify(bob, current)).verdict,
  withPendingEdit: pending.result,
  savedIssue: (await transition(bob)).result,
}, { receipt: 'LIVE_BASELINE_MATCHED', withPendingEdit: false, savedIssue: true });

const evidence = { mode: 'Offline simulation with in-memory data and synthetic users', rows };
if (process.argv.includes('--json')) {
  console.log(JSON.stringify(evidence, null, 2));
} else {
  console.log(evidence.mode);
  for (const { step, ...values } of rows) {
    console.log('\n' + step);
    for (const [name, value] of Object.entries(values)) console.log('  ' + name + ' = ' + value);
  }
  console.log('\nAll ' + rows.length + ' stages matched their expected results.');
}
