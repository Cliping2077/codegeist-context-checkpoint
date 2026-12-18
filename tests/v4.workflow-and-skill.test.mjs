import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { createCheckpointStore } from '../src/server/checkpointStore.mjs';
import { createCheckpointService } from '../src/server/service.mjs';
import {
  extractTrustedValidatorContext,
  createWorkflowValidatorHandler,
} from '../src/server/workflowValidator.mjs';
import { STATES, REASON_CODES } from '../src/core/checkpoint.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');

function createMemoryKvs() {
  const map = new Map();
  return {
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

function makeFakeJiraState() {
  const state = {
    anchor: {
      id: '20002',
      key: 'CHK-2',
      projectKey: 'CHK',
      summary: 'Implement async CSV invoice export worker',
      statusName: 'In Progress',
      description: '## Acceptance Criteria\n- [ ] Emit webhook within 15s\n',
      descriptionPreview: 'Acceptance Criteria: Emit webhook within 15s',
      adfSections: [{ heading: 'Acceptance Criteria', level: 2, bodyHash: 'a'.repeat(64) }],
      adfFacets: null,
      ignoredNonBlockingCount: 0,
    },
    blocker: {
      id: '20001',
      key: 'CHK-1',
      direction: 'is blocked by',
      summary: 'Provision S3 signed export bucket',
      statusName: 'Done',
      description: 'Bucket ready.',
      descriptionPreview: 'Bucket ready.',
    },
    confPage: {
      id: '4227350',
      title: 'Invoice Export Architecture PRD',
      status: 'current',
      versionNumber: 1,
      webui: '/spaces/ENGS/pages/4227350',
      adfSectionCount: 2,
      bodyText: '## Webhook Retry Policy\nExponential backoff 5x.\n',
    },
    failLoad: false,
  };

  const jiraAdapter = {
    async loadLiveContext(targetRef) {
      if (state.failLoad) {
        return {
          ok: false,
          reasonCode: REASON_CODES.SOURCE_UNAVAILABLE,
          anchorMeta: { id: state.anchor.id, key: state.anchor.key, projectKey: 'CHK' },
        };
      }
      if (targetRef !== '20002' && targetRef !== 'CHK-2') {
        return { ok: false, reasonCode: REASON_CODES.ANCHOR_UNAVAILABLE };
      }
      return {
        ok: true,
        verifiedRemovedIds: [],
        verifiedRemovedConfluenceIds: [],
        contextInput: {
          complete: true,
          id: state.anchor.id,
          summary: state.anchor.summary,
          description: state.anchor.description,
          parent: null,
          subtasks: [],
          dependencies: [
            {
              id: state.blocker.id,
              direction: state.blocker.direction,
              summary: state.blocker.summary,
              statusId: state.blocker.statusName,
              description: state.blocker.description,
            },
          ],
          confluencePages: [
            {
              id: state.confPage.id,
              title: state.confPage.title,
              status: state.confPage.status,
              versionNumber: state.confPage.versionNumber,
              adfDoc: state.confPage.bodyText,
            },
          ],
        },
        liveView: {
          anchor: { ...state.anchor },
          parent: null,
          subtasks: [],
          dependencies: [{ ...state.blocker }],
          confluencePages: [{ ...state.confPage }],
        },
      };
    },
  };

  return { state, jiraAdapter };
}

test('v4.0 rovo:skill SKILL.md and third-party coding agent skill bundle satisfy Forge & MCP rules', () => {
  const skillPath = path.join(ROOT, 'skills', 'context-checkpoint', 'SKILL.md');
  assert.equal(fs.existsSync(skillPath), true, 'skills/context-checkpoint/SKILL.md must exist');

  const raw = fs.readFileSync(skillPath, 'utf8');
  assert.match(raw, /^---\r?\n[\s\S]+?\r?\n---\r?\n/);
  assert.match(raw, /name:\s*context-checkpoint/);
  assert.match(
    raw,
    /allowed-tools:\s*capture-context-checkpoint check-context-checkpoint list-project-checkpoints get-handoff-receipt/
  );

  for (const toolKey of [
    'capture-context-checkpoint',
    'check-context-checkpoint',
    'list-project-checkpoints',
    'get-handoff-receipt',
  ]) {
    assert.ok(raw.includes(toolKey), `SKILL.md body must document ${toolKey}`);
  }

  const refPath = path.join(
    ROOT,
    'skills',
    'context-checkpoint',
    'references',
    'receipt-verification.md'
  );
  assert.equal(fs.existsSync(refPath), true, 'Referenced skill playbook file must exist');
  assert.equal(
    fs.existsSync(path.join(ROOT, '.cursor', 'rules', 'context-checkpoint.mdc')),
    true,
    'Cursor MCP rule must exist'
  );
  assert.equal(
    fs.existsSync(path.join(ROOT, 'examples', 'CLAUDE.md')),
    true,
    'Claude Code MCP guardrail template must exist'
  );
  assert.equal(
    fs.existsSync(path.join(ROOT, 'PRIVACY.md')),
    true,
    'Public PRIVACY.md policy must exist'
  );
});

test('v4.0 jira:workflowValidator extractTrustedValidatorContext extracts cloudId & user safely', () => {
  const extracted = extractTrustedValidatorContext(
    {
      issue: { id: 20002, key: 'CHK-2' },
      user: '712020:user-abc-123',
      context: { cloudId: '11111111-2222-3333-4444-555555555555' },
    },
    {}
  );
  assert.equal(extracted.ok, true);
  assert.deepEqual(extracted.principal, {
    accountId: '712020:user-abc-123',
    installScope: '11111111-2222-3333-4444-555555555555',
  });
  assert.equal(extracted.trustedAnchorId, '20002');
  assert.equal(extracted.issueKey, 'CHK-2');

  const fromAri = extractTrustedValidatorContext(
    {
      issue: { id: '20002', key: 'CHK-2' },
      user: { accountId: '712020:user-abc-123' },
    },
    {
      installContext: 'ari:cloud:jira::site/aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee',
    }
  );
  assert.equal(fromAri.ok, true);
  assert.equal(fromAri.principal.installScope, 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee');

  const missingUser = extractTrustedValidatorContext({ issue: { id: '20002' } }, {});
  assert.equal(missingUser.ok, false);
});

test('v4.0 jira:workflowValidator blocks NO_CHECKPOINT, DRIFT, and CANNOT_VERIFY, and passes UNCHANGED', async () => {
  const kvs = createMemoryKvs();
  const store = createCheckpointStore({ kvsClient: kvs });
  const { state, jiraAdapter } = makeFakeJiraState();
  const service = createCheckpointService({ permissionFor: async () => ({edit:true}), store, jiraAdapter });
  const validator = createWorkflowValidatorHandler(service);

  const cloudId = 'aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee';
  const accountId = '712020:alice-dev';
  const transitionPayload = {
    issue: { id: '20002', key: 'CHK-2' },
    user: accountId,
    context: { cloudId },
  };

  // 1. Fail closed when untrusted / missing principal
  const untrustedRes = await validator({ issue: { id: '20002', key: 'CHK-2' } }, {});
  assert.equal(untrustedRes.result, false);
  assert.match(untrustedRes.errorMessage, /CANNOT_VERIFY/);

  // 2. Block transition when no baseline checkpoint exists yet
  const noCpRes = await validator(transitionPayload, { cloudId, accountId });
  assert.equal(noCpRes.result, false);
  assert.match(noCpRes.errorMessage, /NO_CHECKPOINT/);
  assert.match(noCpRes.errorMessage, /CHK-2/);

  // 3. Capture coding-agent baseline -> transition now PASSES
  const cap = await service.captureCheckpoint({
    principal: { accountId, installScope: cloudId },
    trustedAnchorId: '20002',
    slot: 'coding-agent',
  });
  assert.equal(cap.ok, true);

  const passRes = await validator(transitionPayload, { cloudId, accountId });
  assert.deepEqual(passRes, { result: true });

  // Verify WORKFLOW_GATE audit event was recorded without confidential prose
  const postPassCheck = await service.checkContext({
    principal: { accountId, installScope: cloudId },
    trustedAnchorId: '20002',
    slot: 'coding-agent',
  });
  assert.equal(postPassCheck.auditLog[0].source, 'WORKFLOW_GATE');
  assert.equal(postPassCheck.auditLog[0].status, STATES.SAME);

  // 4. Mutate linked Confluence PRD & blocker status -> transition BLOCKS with CCP-V3 receipt & zero raw prose
  state.blocker.statusName = 'In Progress';
  state.confPage.versionNumber = 2;
  state.confPage.bodyText = '## Webhook Retry Policy\nCONFIDENTIAL_SECRET_PHRASE_XYZ99\n';

  const driftRes = await validator(transitionPayload, { cloudId, accountId });
  assert.equal(driftRes.result, false);
  assert.match(driftRes.errorMessage, /CCP-V3-/);
  assert.match(driftRes.errorMessage, /REVIEW_REQUIRED/);
  assert.match(driftRes.errorMessage, /coding-agent/);
  assert.equal(
    driftRes.errorMessage.includes('CONFIDENTIAL_SECRET_PHRASE_XYZ99'),
    false,
    'Validator error message must never leak confidential Jira/Confluence body prose'
  );

  // 5. Simulate unreadable upstream dependency -> transition FAILS CLOSED (CANNOT_VERIFY)
  state.failLoad = true;
  const failClosedRes = await validator(transitionPayload, { cloudId, accountId });
  assert.equal(failClosedRes.result, false);
  assert.match(failClosedRes.errorMessage, /CANNOT_VERIFY/);
  assert.match(failClosedRes.errorMessage, /SOURCE_UNAVAILABLE/);
});
