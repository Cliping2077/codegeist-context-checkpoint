// Native Jira Workflow Transition Gate (`jira:workflowValidator`).
// Blocks Jira status transitions when any active context checkpoint slot on the work item
// exhibits unacknowledged drift (`REVIEW_REQUIRED`), fail-closed verification (`CANNOT_VERIFY`),
// expired baseline (`EXPIRED_BASELINE`), or missing baseline (`NO_CHECKPOINT`).
//
// Security invariants:
// - Strictly zero `asApp()` privilege escalation and zero write scopes.
// - Extracts caller `accountId` and `installScope` from trusted Forge validator event/context.
// - Zero confidential prose in returned workflow validator error messages.
import { createCheckpointService } from './service.mjs';
import { canonicalizeInstallScope } from './checkpointStore.mjs';

export function extractTrustedValidatorContext(payload, context) {
  const accountId =
    (typeof context?.accountId === 'string' && context.accountId.trim()) ||
    (typeof context?.principal?.accountId === 'string' && context.principal.accountId.trim()) ||
    (typeof payload?.user?.accountId === 'string' && payload.user.accountId.trim()) ||
    (typeof payload?.user === 'string' && payload.user.trim()) ||
    '';

  const rawScope =
    (typeof context?.cloudId === 'string' && context.cloudId.trim()) ||
    (typeof context?.installContext === 'string' && context.installContext.trim()) ||
    (typeof payload?.context?.cloudId === 'string' && payload.context.cloudId.trim()) ||
    '';
  const installScope = canonicalizeInstallScope(rawScope);
  const siteUrl =
    (typeof context?.siteUrl === 'string' && context.siteUrl.trim()) ||
    (typeof payload?.context?.siteUrl === 'string' && payload.context.siteUrl.trim()) ||
    null;

  const rawIssueId = payload?.issue?.id;
  const issueId =
    rawIssueId !== undefined && rawIssueId !== null ? String(rawIssueId).trim() : '';
  const issueKey =
    typeof payload?.issue?.key === 'string' && payload.issue.key.trim()
      ? payload.issue.key.trim()
      : null;

  if (!accountId || !installScope || !issueId) {
    return { ok: false };
  }

  return {
    ok: true,
    principal: { accountId, installScope, ...(siteUrl ? { siteUrl } : {}) },
    trustedAnchorId: issueId,
    issueKey,
  };
}

export function createWorkflowValidatorHandler(service = createCheckpointService()) {
  return async function runWorkflowValidator(payload, context) {
    const trusted = extractTrustedValidatorContext(payload, context);
    if (!trusted.ok) {
      return {
        result: false,
        errorMessage:
          'Context Checkpoint Gate [CANNOT_VERIFY]: Unable to establish trusted caller or work item context for workflow transition.',
      };
    }

    // REST still reflects the persisted issue while a transition is being validated.
    const pending = payload?.modifiedFields;
    if (pending != null && (typeof pending !== 'object' || Array.isArray(pending) ||
        Object.keys(pending).some(k => /^(summary|description|parent|issuelinks?|subtasks?)$/i.test(k)))) {
      return {result:false,errorMessage:'Context Checkpoint [REVIEW_REQUIRED] Save requirement changes separately, then check the saved issue before transitioning.'};
    }
    const outcome = await service.validateWorkflowTransition({
      principal: trusted.principal,
      trustedAnchorId: trusted.trustedAnchorId,
      issueKey: trusted.issueKey,
    });

    if (outcome.result === true) {
      return { result: true };
    }

    return {
      result: false,
      errorMessage:
        outcome.errorMessage ||
        'Context Checkpoint Gate [CANNOT_VERIFY]: Context verification did not pass.',
    };
  };
}

export const workflowValidatorHandler = createWorkflowValidatorHandler();
