// Forge Custom UI Resolver entry point for jira:issuePanel.
// Extracts caller accountId, installation context, and issue ID strictly from trusted req.context.
// Ignores and rejects forged accountId / mismatched issueId in client payloads.
import ResolverPkg from '@forge/resolver';
import { createCheckpointService } from './service.mjs';
import { STATES, REASON_CODES, RECOMMENDATIONS } from '../core/checkpoint.mjs';

const ResolverClass =
  typeof ResolverPkg === 'function' ? ResolverPkg : ResolverPkg?.default;

export function extractTrustedPanelContext(req) {
  const ctx = req?.context;
  if (!ctx || typeof ctx !== 'object') {
    return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
  }

  const accountId = typeof ctx.accountId === 'string' ? ctx.accountId.trim() : '';
  const installScope =
    (typeof ctx.cloudId === 'string' && ctx.cloudId.trim()) ||
    (typeof ctx.installContext === 'string' && ctx.installContext.trim()) ||
    '';
  const issue = ctx.extension?.issue;
  const issueId = issue?.id !== undefined && issue?.id !== null ? String(issue.id).trim() : '';
  const issueKey = typeof issue?.key === 'string' ? issue.key.trim() : null;

  if (!accountId || !installScope || !issueId) {
    return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
  }

  // If payload specified an anchorId/issueId that disagrees with extension context, reject!
  const payload = req?.payload;
  if (payload && typeof payload === 'object') {
    if (payload.anchorId !== undefined && String(payload.anchorId) !== issueId) {
      return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
    }
    if (payload.issueKey && issueKey && String(payload.issueKey) !== issueKey) {
      return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
    }
  }

  return {
    ok: true,
    principal: { accountId, installScope },
    trustedAnchorId: issueId,
    trustedIssueKey: issueKey,
  };
}

function untrustedFailure() {
  return {
    ok: false,
    errorCode: REASON_CODES.UNTRUSTED_CONTEXT,
    report: {
      status: STATES.UNKNOWN,
      checkedAt: new Date().toISOString(),
      scope: null,
      changes: [],
      reasonCodes: [REASON_CODES.UNTRUSTED_CONTEXT],
      recommendation: RECOMMENDATIONS[STATES.UNKNOWN],
      unavailableNotice: 'Unable to verify caller or issue context.',
      liveView: null,
    },
  };
}

export function createResolverHandlers(service = createCheckpointService()) {
  return {
    async getStatus(req) {
      const trusted = extractTrustedPanelContext(req);
      if (!trusted.ok) return untrustedFailure();
      const report = await service.checkContext({
        principal: trusted.principal,
        trustedAnchorId: trusted.trustedAnchorId,
        issueIdOrKey: trusted.trustedAnchorId,
        includeLivePreviews: true,
      });
      return { ok: true, issueKey: trusted.trustedIssueKey, report };
    },

    async captureCheckpoint(req) {
      const trusted = extractTrustedPanelContext(req);
      if (!trusted.ok) return untrustedFailure();
      const confirmReplace = req?.payload?.confirmReplace === true;
      const result = await service.captureCheckpoint({
        principal: trusted.principal,
        trustedAnchorId: trusted.trustedAnchorId,
        confirmReplace,
      });
      return { ...result, issueKey: trusted.trustedIssueKey };
    },

    async deleteCheckpoint(req) {
      const trusted = extractTrustedPanelContext(req);
      if (!trusted.ok) return untrustedFailure();
      const result = await service.deleteCheckpoint({
        principal: trusted.principal,
        trustedAnchorId: trusted.trustedAnchorId,
      });
      return { ...result, issueKey: trusted.trustedIssueKey };
    },
  };
}

const defaultService = createCheckpointService();
const handlers = createResolverHandlers(defaultService);
const resolver = new ResolverClass();

resolver.define('getStatus', (req) => handlers.getStatus(req));
resolver.define('recheck', (req) => handlers.getStatus(req));
resolver.define('captureCheckpoint', (req) => handlers.captureCheckpoint(req));
resolver.define('deleteCheckpoint', (req) => handlers.deleteCheckpoint(req));

export const handler = resolver.getDefinitions();
