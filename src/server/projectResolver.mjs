// Forge Custom UI Resolver entry point for jira:projectPage ("Context Drift Radar" v3.0).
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
    principal: { accountId, installScope },
    trustedProjectKey: projectKey.toUpperCase(),
  };
}

export function createProjectResolverHandlers(service = createCheckpointService()) {
  return {
    async sweepProject(req) {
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
      const slot = req?.payload?.slot || 'default';
      const capRes = await service.captureCheckpoint({
        principal: trusted.principal,
        issueIdOrKey: rawKey.toUpperCase(),
        slot,
        confirmReplace: req?.payload?.confirmReplace === true,
        actorSource: 'RADAR',
      });
      if (!capRes.ok) return capRes;
      return this.sweepProject(req);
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
        .slice(0, 10);

      const slot = req?.payload?.slot || 'default';
      let capturedCount = 0;
      for (const issueKey of validProjectKeys) {
        const res = await service.captureCheckpoint({
          principal: trusted.principal,
          issueIdOrKey: issueKey,
          slot,
          confirmReplace: false,
          actorSource: 'RADAR',
        });
        if (res.ok) capturedCount += 1;
      }

      const swept = await this.sweepProject(req);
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
