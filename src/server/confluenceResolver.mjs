// Forge Confluence Content Byline Resolver & Dynamic Properties Handler.
// Powers bidirectional Jira <-> Confluence reverse-impact awareness:
// when a PM opens a Confluence specification page, displays which active Jira coding-agent
// baselines are locked to this page version and whether edits triggered drift / blocked transitions.
import ResolverPkg from '@forge/resolver';
import { createCheckpointService } from './service.mjs';
import { canonicalizeInstallScope } from './checkpointStore.mjs';
import { isValidIssueId, REASON_CODES } from '../core/checkpoint.mjs';

const ResolverClass =
  typeof ResolverPkg === 'function' ? ResolverPkg : ResolverPkg?.default;

function normalizeInstallScope(ctx) {
  const raw =
    (typeof ctx?.cloudId === 'string' && ctx.cloudId.trim()) ||
    (typeof ctx?.installContext === 'string' && ctx.installContext.trim()) ||
    '';
  return canonicalizeInstallScope(raw);
}

export function extractTrustedConfluenceContext(reqOrPayload, maybeContext = null) {
  const isResolverReq = maybeContext === null && reqOrPayload && typeof reqOrPayload === 'object' && 'context' in reqOrPayload;
  const ctx = isResolverReq ? reqOrPayload.context : maybeContext;
  const ext = isResolverReq ? ctx?.extension : reqOrPayload?.extension || ctx?.extension;

  const accountId =
    (typeof ctx?.accountId === 'string' && ctx.accountId.trim()) ||
    (typeof ctx?.principal?.accountId === 'string' && ctx.principal.accountId.trim()) ||
    '';
  const installScope = normalizeInstallScope(ctx);
  const siteUrl = typeof ctx?.siteUrl === 'string' && ctx.siteUrl.trim() ? ctx.siteUrl.trim() : null;
  const rawPageId = ext?.content?.id;
  const pageId =
    rawPageId !== undefined && rawPageId !== null ? String(rawPageId).trim() : '';

  if (!accountId || !installScope || !isValidIssueId(pageId)) {
    return { ok: false, reasonCode: REASON_CODES.UNTRUSTED_CONTEXT };
  }

  return {
    ok: true,
    principal: { accountId, installScope, ...(siteUrl ? { siteUrl } : {}) },
    pageId,
    spaceKey: typeof ext?.space?.key === 'string' ? ext.space.key.trim() : null,
  };
}

export function createConfluenceHandlers(service = createCheckpointService()) {
  return {
    async getPageImpact(req) {
      const trusted = extractTrustedConfluenceContext(req);
      if (!trusted.ok) {
        return {
          ok: false,
          errorCode: REASON_CODES.UNTRUSTED_CONTEXT,
          summary: {
            activeLocksCount: 0,
            freshCount: 0,
            driftedCount: 0,
            cannotVerifyCount: 0,
            workflowGatesBlockedCount: 0,
          },
          items: [],
        };
      }
      return service.inspectConfluenceImpact({
        principal: trusted.principal,
        pageId: trusted.pageId,
        fastBylineOnly: false,
      });
    },

    async getDynamicProperties(payload, context) {
      const trusted = extractTrustedConfluenceContext(payload, context);
      if (!trusted.ok) {
        return {
          title: 'Context Checkpoint',
          tooltip: 'Inspect Jira coding-agent baselines locked to this Confluence specification.',
        };
      }
      const impact = await service.inspectConfluenceImpact({
        principal: trusted.principal,
        pageId: trusted.pageId,
        fastBylineOnly: true,
      });
      return {
        title: impact.bylineTitle || 'Context Checkpoint',
        tooltip:
          impact.bylineTooltip ||
          'Inspect Jira coding-agent baselines locked to this Confluence specification.',
      };
    },
  };
}

const defaultService = createCheckpointService();
const handlers = createConfluenceHandlers(defaultService);
const resolver = new ResolverClass();

resolver.define('getPageImpact', (req) => handlers.getPageImpact(req));

export const confluenceHandler = resolver.getDefinitions();
export const confluenceBylinePropsHandler = handlers.getDynamicProperties;
