// Native Zero-Trust Forge Product Event Trigger (`trigger` module — v9.0).
// Listens to `avi:jira:updated:issue` and `avi:confluence:updated:page` to record
// privacy-safe, SHA-256 keyed numeric mutation pulses in Forge KVS (`storage:app`).
//
// Security invariants:
// - Strictly zero elevated product REST calls and zero raw issue/page prose stored.
// - Stores only canonical site scope hash + numeric entity ID hash + UTC timestamp + integer version.
import {
  createCheckpointStore,
  canonicalizeInstallScope,
} from './checkpointStore.mjs';
import { isValidIssueId } from '../core/checkpoint.mjs';

export function extractTrustedTriggerPulse(event, context) {
  const rawScope =
    (typeof context?.installContext === 'string' && context.installContext.trim()) ||
    (typeof context?.cloudId === 'string' && context.cloudId.trim()) ||
    (typeof event?.context?.cloudId === 'string' && event.context.cloudId.trim()) ||
    '';
  const installScope = canonicalizeInstallScope(rawScope);
  if (!installScope || installScope.length < 2) {
    return { ok: false, reason: 'MISSING_INSTALL_SCOPE' };
  }

  const eventType = typeof event?.eventType === 'string' ? event.eventType.trim() : '';

  // Confluence page update event (`avi:confluence:updated:page`)
  const rawContentId = event?.content?.id ?? event?.page?.id ?? null;
  if (
    eventType.includes('confluence') ||
    (rawContentId !== null && rawContentId !== undefined && !event?.issue)
  ) {
    const pageId = rawContentId !== null && rawContentId !== undefined ? String(rawContentId).trim() : '';
    if (!isValidIssueId(pageId)) {
      return { ok: false, reason: 'INVALID_CONFLUENCE_ID' };
    }
    const rawVer = event?.content?.version?.number ?? event?.version?.number ?? null;
    const versionNumber = Number.isInteger(rawVer) && rawVer > 0 ? rawVer : null;
    const rawAt =
      (typeof event?.timestamp === 'string' && event.timestamp) ||
      (typeof event?.content?.version?.when === 'string' && event.content.version.when) ||
      null;
    return {
      ok: true,
      installScope,
      sourceKind: 'confluence',
      sourceId: pageId,
      versionNumber,
      eventAt: rawAt,
    };
  }

  // Jira issue update event (`avi:jira:updated:issue`)
  const rawIssueId = event?.issue?.id ?? null;
  const issueId = rawIssueId !== null && rawIssueId !== undefined ? String(rawIssueId).trim() : '';
  if (!isValidIssueId(issueId)) {
    return { ok: false, reason: 'INVALID_JIRA_ID' };
  }
  const rawAt =
    (typeof event?.timestamp === 'string' && event.timestamp) ||
    (typeof event?.issue?.fields?.updated === 'string' && event.issue.fields.updated) ||
    null;

  return {
    ok: true,
    installScope,
    sourceKind: 'jira',
    sourceId: issueId,
    versionNumber: null,
    eventAt: rawAt,
  };
}

export function createEventPulseHandler(store = createCheckpointStore()) {
  return async function handleProductMutationEvent(event, context) {
    const parsed = extractTrustedTriggerPulse(event, context);
    if (!parsed.ok) {
      return { recorded: false, reason: parsed.reason };
    }
    const pulse = await store.recordPlatformEventPulse({
      installScope: parsed.installScope,
      sourceKind: parsed.sourceKind,
      sourceId: parsed.sourceId,
      versionNumber: parsed.versionNumber,
      eventAt: parsed.eventAt,
    });
    return {
      recorded: true,
      sourceKind: pulse.sourceKind,
      eventCount: pulse.eventCount,
      lastEventAt: pulse.lastEventAt,
    };
  };
}

export const eventPulseHandler = createEventPulseHandler();
