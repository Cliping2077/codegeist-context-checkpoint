// 4-Tool Deterministic Atlassian MCP (`rovo:mcp`) & Native Rovo Sentinel Agent (`rovo:agent`) Handlers:
// 1. capture-context-checkpoint (CREATE): Locks a named baseline slot for an issue under caller permissions
// 2. check-context-checkpoint   (GET)   : Verifies Jira fields, structural ADF sections, blockers, and Confluence specs
// 3. list-project-checkpoints   (GET)   : Sweeps and re-verifies caller's tracked checkpoints in a Jira project
// 4. get-handoff-receipt        (GET)   : Generates tamper-evident Merkle SHA-256 PR verification receipt & handoff contract
//
// Security invariants:
// - Principal (`accountId`, `installScope`) extracted strictly from platform `context` (2nd arg), NEVER `payload`.
// - Zero raw confidential descriptions or snapshot bodies returned.
import { createCheckpointService, isValidIssueKeyOrId } from './service.mjs';
import { isValidProjectKey, canonicalizeInstallScope } from './checkpointStore.mjs';
import { STATES, REASON_CODES, RECOMMENDATIONS } from '../core/checkpoint.mjs';

export function extractTrustedMcpPrincipal(payload, context) {
  void payload;
  const accountId =
    (typeof context?.principal?.accountId === 'string' && context.principal.accountId.trim()) ||
    (typeof context?.accountId === 'string' && context.accountId.trim()) ||
    '';

  const rawScope =
    (typeof context?.cloudId === 'string' && context.cloudId.trim()) ||
    (typeof context?.installContext === 'string' && context.installContext.trim()) ||
    '';
  const installScope = canonicalizeInstallScope(rawScope);

  if (!accountId || !installScope) {
    return { ok: false };
  }
  return {
    ok: true,
    principal: { accountId, installScope },
  };
}

function untrustedMcpResponse(readOnly = true) {
  return {
    deterministic: true,
    readOnly,
    status: STATES.UNKNOWN,
    checkedAt: new Date().toISOString(),
    changes: [],
    reasonCodes: [REASON_CODES.UNTRUSTED_CONTEXT],
    recommendation: RECOMMENDATIONS[STATES.UNKNOWN],
  };
}

function formatCompactMcpReport(report, fallbackIssueKey) {
  return {
    deterministic: true,
    readOnly: true,
    issueKey: report.scope?.anchorKey || fallbackIssueKey.toUpperCase(),
    slot: report.slot || 'default',
    status: report.status,
    checkedAt: report.checkedAt,
    ...(report.checkpointAt ? { checkpointAt: report.checkpointAt } : {}),
    ...(report.merkle?.receiptId ? { receiptId: report.merkle.receiptId } : {}),
    ...(report.merkle?.currentRoot ? { merkleRoot: report.merkle.currentRoot } : {}),
    ...(report.scope
      ? {
          scope: {
            includedFields: report.scope.includedFields,
            adfSectionCount: report.scope.adfSectionCount ?? 0,
            readableBlockingCount: report.scope.readableBlockingCount ?? 0,
            readableConfluenceCount: report.scope.readableConfluenceCount ?? 0,
            complete: report.scope.complete,
          },
        }
      : {}),
    changes: report.changes.map((c) => ({
      kind: c.kind,
      field: c.field,
      ...(c.sourceKey ? { sourceKey: c.sourceKey } : {}),
      ...(c.detail ? { detail: c.detail } : {}),
    })),
    ...(report.structuralDiff &&
    (report.structuralDiff.facetChanges?.length > 0 ||
      report.structuralDiff.sectionDiffs?.length > 0)
      ? {
          structuralDiff: {
            facets: report.structuralDiff.facetChanges.map((f) => f.label),
            sections: report.structuralDiff.sectionDiffs.map((s) => ({
              changeType: s.changeType,
              ...(s.liveHeading ? { section: s.liveHeading } : {}),
              ...(s.removedCount ? { removedCount: s.removedCount } : {}),
            })),
          },
        }
      : {}),
    reasonCodes: report.reasonCodes,
    recommendation: report.recommendation,
  };
}

export function createMcpSuite(service = createCheckpointService()) {
  return {
    async checkContextCheckpoint(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(true);

      const rawIssueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!isValidIssueKeyOrId(rawIssueKey)) {
        return {
          deterministic: true,
          readOnly: true,
          status: STATES.UNKNOWN,
          checkedAt: new Date().toISOString(),
          changes: [],
          reasonCodes: [REASON_CODES.INCOMPLETE_CONTEXT],
          recommendation:
            'Provide a valid Jira issue key (for example, PROJ-123) to verify your personal context checkpoint.',
        };
      }

      const slot = payload?.slot || 'default';
      const report = await service.checkContext({
        principal: trusted.principal,
        issueIdOrKey: rawIssueKey,
        slot,
        includeLivePreviews: false,
        actorSource: 'MCP',
        recordAudit: true,
      });

      return formatCompactMcpReport(report, rawIssueKey);
    },

    async captureContextCheckpoint(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(false);

      const rawIssueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!isValidIssueKeyOrId(rawIssueKey)) {
        return {
          deterministic: true,
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          recommendation:
            'Provide a valid Jira issue key (for example, PROJ-123) to capture a personal context checkpoint.',
        };
      }

      const slot = payload?.slot || 'default';
      const confirmReplace = payload?.confirmReplace === true;
      const res = await service.captureCheckpoint({
        principal: trusted.principal,
        issueIdOrKey: rawIssueKey,
        slot,
        confirmReplace,
        actorSource: 'MCP',
      });

      if (!res.ok) {
        return {
          deterministic: true,
          ok: false,
          errorCode: res.errorCode,
          slot: res.slot || slot,
          message:
            res.message ||
            'Could not capture a complete context checkpoint under your current permissions.',
          ...(res.report ? { status: res.report.status, reasonCodes: res.report.reasonCodes } : {}),
        };
      }

      return {
        deterministic: true,
        ok: true,
        ...formatCompactMcpReport(res.report, rawIssueKey),
        readOnly: false,
      };
    },

    async listProjectCheckpoints(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(true);

      const rawProjectKey =
        typeof payload?.projectKey === 'string' ? payload.projectKey.trim() : '';
      if (!isValidProjectKey(rawProjectKey)) {
        return {
          deterministic: true,
          readOnly: true,
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          recommendation: 'Provide a valid Jira project key (for example, PROJ).',
        };
      }

      const sweep = await service.sweepProjectCheckpoints({
        principal: trusted.principal,
        projectKey: rawProjectKey,
        actorSource: 'MCP',
      });

      return {
        deterministic: true,
        readOnly: true,
        ok: sweep.ok,
        summary: sweep.summary,
        items: sweep.items.map((it) => ({
          issueKey: it.issueKey,
          slot: it.slot,
          status: it.status,
          capturedAt: it.capturedAt,
          checkedAt: it.checkedAt,
          driftCount: it.driftCount,
          blockingCount: it.blockingCount,
          confluenceCount: it.confluenceCount,
          changes: it.changes,
          reasonCodes: it.reasonCodes,
          receiptId: it.receiptId,
        })),
      };
    },

    async getHandoffReceipt(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(true);

      const rawIssueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!isValidIssueKeyOrId(rawIssueKey)) {
        return {
          deterministic: true,
          readOnly: true,
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          recommendation: 'Provide a valid Jira issue key (for example, PROJ-123).',
        };
      }

      const slot = payload?.slot || 'default';
      const report = await service.checkContext({
        principal: trusted.principal,
        issueIdOrKey: rawIssueKey,
        slot,
        includeLivePreviews: false,
        actorSource: 'MCP',
        recordAudit: true,
      });

      return {
        deterministic: true,
        readOnly: true,
        ok: true,
        issueKey: report.scope?.anchorKey || rawIssueKey.toUpperCase(),
        slot: report.slot || 'default',
        status: report.status,
        receiptId: report.merkle?.receiptId || null,
        baselineMerkleRoot: report.merkle?.baselineRoot || null,
        liveMerkleRoot: report.merkle?.currentRoot || null,
        prVerificationReceiptMarkdown: report.artifacts?.prReceipt || '',
        agentHandoffContractMarkdown: report.artifacts?.handoffPrompt || '',
      };
    },
  };
}

// Backwards-compatible factory used by existing contract tests
export function createMcpHandler(service = createCheckpointService()) {
  return createMcpSuite(service).checkContextCheckpoint;
}

const defaultSuite = createMcpSuite();
export const captureContextCheckpoint = defaultSuite.captureContextCheckpoint;
export const checkContextCheckpoint = defaultSuite.checkContextCheckpoint;
export const listProjectCheckpoints = defaultSuite.listProjectCheckpoints;
export const getHandoffReceipt = defaultSuite.getHandoffReceipt;
export const handler = checkContextCheckpoint;
