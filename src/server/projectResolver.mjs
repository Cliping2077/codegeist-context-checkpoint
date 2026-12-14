// Forge Custom UI Resolver entry point for jira:projectPage ("Context Drift Radar").
// Extracts caller accountId, installation scope, and project key strictly from trusted req.context.
import ResolverPkg from '@forge/resolver';
import { createCheckpointService } from './service.mjs';
import { REASON_CODES } from '../core/checkpoint.mjs';
import { isValidProjectKey } from './checkpointStore.mjs';

const ResolverClass =
  typeof ResolverPkg === 'function' ? ResolverPkg : ResolverPkg?.default;

export function extractTrustedProjectContext(req) {
  const ctx = req?.context;
  if (!ctx || typeof ctx !== 'object') {
    return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
  }

  const accountId = typeof ctx.accountId === 'string' ? ctx.accountId.trim() : '';
  const installScope =
    (typeof ctx.cloudId === 'string' && ctx.cloudId.trim()) ||
    (typeof ctx.installContext === 'string' && ctx.installContext.trim()) ||
    '';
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
        };
      }
      return service.sweepProjectCheckpoints({
        principal: trusted.principal,
        projectKey: trusted.trustedProjectKey,
        actorSource: 'RADAR',
      });
    },
  };
}

const defaultService = createCheckpointService();
const handlers = createProjectResolverHandlers(defaultService);
const resolver = new ResolverClass();

resolver.define('getProjectRadar', (req) => handlers.sweepProject(req));
resolver.define('sweepProject', (req) => handlers.sweepProject(req));

export const projectHandler = resolver.getDefinitions();
