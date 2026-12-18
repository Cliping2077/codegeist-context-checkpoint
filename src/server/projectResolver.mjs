// Forge Custom UI Resolver entry point for jira:projectPage ("Context Drift Radar").
// Supports live parallel drift sweep, JQL auto-discovery of untracked project work items,
// one-click single-issue baseline capture, and one-click batch baseline capture for sprint kickoff.
import ResolverPkg from '@forge/resolver';
import { createCheckpointService, isValidIssueKeyOrId } from './service.mjs';
import { REASON_CODES } from '../core/checkpoint.mjs';
import { isValidProjectKey, canonicalizeInstallScope } from './checkpointStore.mjs';

const ResolverClass =
  typeof ResolverPkg === 'function' ? ResolverPkg : ResolverPkg?.default;

export function extractTrustedProjectContext(req) {
  const ctx = req?.context;
  if (!ctx || typeof ctx !== 'object') {
    return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
  }

  const accountId = typeof ctx.accountId === 'string' ? ctx.accountId.trim() : '';
  const rawScope =
    (typeof ctx.cloudId === 'string' && ctx.cloudId.trim()) ||
    (typeof ctx.installContext === 'string' && ctx.installContext.trim()) ||
    '';
  const installScope = canonicalizeInstallScope(rawScope);
  const siteUrl = typeof ctx.siteUrl === 'string' && ctx.siteUrl.trim() ? ctx.siteUrl.trim() : null;
  const projectKey =
    typeof ctx.extension?.project?.key === 'string' ? ctx.extension.project.key.trim() : '';

  if (!accountId || !installScope || !isValidProjectKey(projectKey)) {
    return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
  }

  if (
    req?.payload?.projectKey &&
    String(req.payload.projectKey).trim().toUpperCase() !== projectKey.toUpperCase()
  ) {
    return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
  }

  return {
    ok: true,
    principal: { accountId, installScope, ...(siteUrl ? { siteUrl } : {}) },
    trustedProjectKey: projectKey.toUpperCase(),
  };
}

export function createProjectResolverHandlers(service = createCheckpointService()) {
  return {
    async sweepProject(req, { deadlineMs = null } = {}) {
      const trusted = extractTrustedProjectContext(req);
      if (!trusted.ok) {
        return {
          ok: false,
          errorCode: REASON_CODES.UNTRUSTED_CONTEXT,
          summary: null,
          items: [],
          untrackedItems: [],
        };
      }
      return service.sweepProjectCheckpoints({
        principal: trusted.principal,
        projectKey: trusted.trustedProjectKey,
        actorSource: 'RADAR',
        includeDiscoveredUntracked: true,
        deadlineMs: deadlineMs || Date.now() + 19_000,
      });
    },

    async captureIssueFromRadar(req) {
      const trusted = extractTrustedProjectContext(req);
      if (!trusted.ok) {
        return { ok: false, errorCode: REASON_CODES.UNTRUSTED_CONTEXT };
      }
      const rawKey = typeof req?.payload?.issueKey === 'string' ? req.payload.issueKey.trim() : '';
      if (
        !isValidIssueKeyOrId(rawKey) ||
        !rawKey.toUpperCase().startsWith(`${trusted.trustedProjectKey}-`)
      ) {
        return {
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          message: `Issue key must belong to project ${trusted.trustedProjectKey}.`,
        };
      }
      const deadlineMs = Date.now() + 19_000;
      const slot = req?.payload?.slot || 'coding-agent';
      const capRes = await service.captureCheckpoint({
        principal: trusted.principal,
        issueIdOrKey: rawKey.toUpperCase(),
        expectedProjectKey: trusted.trustedProjectKey,
        slot,
        confirmReplace: req?.payload?.confirmReplace === true,
        actorSource: 'RADAR',
        deadlineMs,
      });
      if (!capRes.ok) return capRes;
      return this.sweepProject(req, { deadlineMs });
    },

    async batchCaptureUntracked(req) {
      const trusted = extractTrustedProjectContext(req);
      if (!trusted.ok) {
        return { ok: false, errorCode: REASON_CODES.UNTRUSTED_CONTEXT };
      }
      const rawKeys = Array.isArray(req?.payload?.issueKeys) ? req.payload.issueKeys : [];
      const validProjectKeys = rawKeys
        .filter((k) => typeof k === 'string' && isValidIssueKeyOrId(k))
        .map((k) => k.trim().toUpperCase())
        .filter((k) => k.startsWith(`${trusted.trustedProjectKey}-`))
        .slice(0, 15);

      const invocationDeadlineMs = Date.now() + 20_000;
      const batchPhaseDeadlineMs = Date.now() + 10_000;
      const slot = req?.payload?.slot || 'coding-agent';
      let capturedCount = 0;
      const lanes = Math.min(3, Math.max(1, validProjectKeys.length));
      let nextIdx = 0;
      await Promise.all(
        Array.from({ length: lanes }, async () => {
          while (nextIdx < validProjectKeys.length) {
            if (Date.now() >= batchPhaseDeadlineMs) {
              break;
            }
            const issueKey = validProjectKeys[nextIdx++];
            const res = await service.captureCheckpoint({
              principal: trusted.principal,
              issueIdOrKey: issueKey,
              expectedProjectKey: trusted.trustedProjectKey,
              slot,
              confirmReplace: false,
              actorSource: 'RADAR',
              deadlineMs: batchPhaseDeadlineMs + 2_000,
            });
            if (res.ok) capturedCount += 1;
          }
        })
      );

      const swept = await this.sweepProject(req, { deadlineMs: invocationDeadlineMs });
      return { ...swept, batchCapturedCount: capturedCount };
    },
  };
}

const defaultService = createCheckpointService();
const handlers = createProjectResolverHandlers(defaultService);
const resolver = new ResolverClass();

resolver.define('getProjectRadar', (req) => handlers.sweepProject(req));
resolver.define('sweepProject', (req) => handlers.sweepProject(req));
resolver.define('captureIssueFromRadar', (req) => handlers.captureIssueFromRadar(req));
resolver.define('batchCaptureUntracked', (req) => handlers.batchCaptureUntracked(req));

export const projectHandler = resolver.getDefinitions();
