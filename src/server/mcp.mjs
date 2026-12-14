// Read-only Rovo MCP / Action handler (`check_context_checkpoint`).
// Shares the exact deterministic verification service with the Jira issue panel UI.
// Never trusts user-supplied accountId parameters; extracts principal strictly from Forge/Rovo context.
// Returns minimal structured status without raw snapshot or issue body text.
import { createCheckpointService, isValidIssueKeyOrId } from './service.mjs';
import { STATES, REASON_CODES, RECOMMENDATIONS } from '../core/checkpoint.mjs';

export function extractTrustedMcpPrincipal(payload, context) {
  // Strictly extract principal and installation scope from the Forge platform `context` (2nd arg).
  // NEVER trust `payload.accountId` or `payload.context` from tool/action payload arguments.
  void payload;
  const accountId =
    (typeof context?.principal?.accountId === 'string' && context.principal.accountId.trim()) ||
    (typeof context?.accountId === 'string' && context.accountId.trim()) ||
    '';

  const installScope =
    (typeof context?.cloudId === 'string' && context.cloudId.trim()) ||
    (typeof context?.installContext === 'string' && context.installContext.trim()) ||
    '';

  if (!accountId || !installScope) {
    return { ok: false };
  }
  return {
    ok: true,
    principal: { accountId, installScope },
  };
}

export function createMcpHandler(service = createCheckpointService()) {
  return async function checkContextCheckpointAction(payload, context) {
    const checkedAt = new Date().toISOString();
    const trusted = extractTrustedMcpPrincipal(payload, context);
    if (!trusted.ok) {
      return {
        deterministic: true,
        readOnly: true,
        status: STATES.UNKNOWN,
        checkedAt,
        changes: [],
        reasonCodes: [REASON_CODES.UNTRUSTED_CONTEXT],
        recommendation: RECOMMENDATIONS[STATES.UNKNOWN],
      };
    }

    const rawIssueKey =
      typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';

    if (!isValidIssueKeyOrId(rawIssueKey)) {
      return {
        deterministic: true,
        readOnly: true,
        status: STATES.UNKNOWN,
        checkedAt,
        changes: [],
        reasonCodes: [REASON_CODES.INCOMPLETE_CONTEXT],
        recommendation:
          'Provide a valid Jira issue key (for example, PROJ-123) to verify your personal context checkpoint.',
      };
    }

    const report = await service.checkContext({
      principal: trusted.principal,
      issueIdOrKey: rawIssueKey,
      includeLivePreviews: false,
    });

    // Minimal, zero-raw-body output contract for MCP agents
    return {
      deterministic: true,
      readOnly: true,
      issueKey: report.scope?.anchorKey || rawIssueKey.toUpperCase(),
      status: report.status,
      checkedAt: report.checkedAt,
      ...(report.checkpointAt ? { checkpointAt: report.checkpointAt } : {}),
      ...(report.scope
        ? {
            scope: {
              includedFields: report.scope.includedFields,
              readableBlockingCount: report.scope.readableBlockingCount ?? 0,
              complete: report.scope.complete,
            },
          }
        : {}),
      changes: report.changes.map((c) => ({
        kind: c.kind,
        field: c.field,
        ...(c.sourceKey ? { sourceKey: c.sourceKey } : {}),
      })),
      reasonCodes: report.reasonCodes,
      recommendation: report.recommendation,
    };
  };
}

export const checkContextCheckpoint = createMcpHandler();
export const handler = checkContextCheckpoint;
