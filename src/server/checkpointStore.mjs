// Forge KVS store v2.0:
// - Cryptographic owner isolation (`installScope + accountId + anchorId + slot`)
// - Named baseline slots (`default`, `coding-agent`, `pre-pr`, etc., up to 5 per issue)
// - Per-slot 15-event privacy-safe audit ring buffer (zero raw issue text)
// - Personal Project Drift Radar index (`installScope + accountId + projectKey`, stores numeric anchorId + slot ONLY)
// - 30-day read-time TTL enforcement
import { createHash } from 'node:crypto';
import {
  isValidIssueId,
  isValidSnapshotShape,
  isSnapshotExpired,
  normalizeSlotName,
  LIMITS,
  REASON_CODES,
} from '../core/checkpoint.mjs';

export class StoreSecurityError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'StoreSecurityError';
    this.code = code;
  }
}

export function validateTrustedPrincipal({ installScope, accountId, anchorId }) {
  if (typeof accountId !== 'string' || accountId.trim().length < 3 || accountId.length > 128) {
    throw new StoreSecurityError(
      REASON_CODES.UNTRUSTED_CONTEXT,
      'Missing or invalid trusted user accountId'
    );
  }
  if (typeof installScope !== 'string' || installScope.trim().length < 2 || installScope.length > 256) {
    throw new StoreSecurityError(
      REASON_CODES.UNTRUSTED_CONTEXT,
      'Missing or invalid trusted installation scope'
    );
  }
  if (!isValidIssueId(anchorId)) {
    throw new StoreSecurityError(
      REASON_CODES.INCOMPLETE_CONTEXT,
      'Missing or invalid numeric anchor issue ID'
    );
  }
}

export function isValidProjectKey(projectKey) {
  return typeof projectKey === 'string' && /^[A-Z][A-Z0-9_]{0,19}$/i.test(projectKey.trim());
}

const SITE_UUID_SUFFIX =
  /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})$/i;

// Canonicalize Forge install scopes across all 7 modules (`jira:issuePanel`, `jira:projectPage`,
// `jira:workflowValidator`, `confluence:contentBylineItem`, `rovo:mcp`, `rovo:agent`) so that
// `ari:cloud:jira::site/<uuid>`, `ari:cloud:confluence::site/<uuid>`, and raw `<uuid>` all map
// deterministically to the same site-scoped cryptographic KVS partition.
export function canonicalizeInstallScope(installScope) {
  if (typeof installScope !== 'string') return '';
  const trimmed = installScope.trim();
  if (!trimmed) return '';
  const match = SITE_UUID_SUFFIX.exec(trimmed);
  return match ? match[1].toLowerCase() : trimmed;
}

export function computeOwnerHash(installScope, accountId) {
  const scope = canonicalizeInstallScope(installScope);
  return createHash('sha256')
    .update(`owner:v1|${scope}|${accountId.trim()}`, 'utf8')
    .digest('hex');
}

export function buildCheckpointKey({ installScope, accountId, anchorId, slot = 'default' }) {
  validateTrustedPrincipal({ installScope, accountId, anchorId });
  const scope = canonicalizeInstallScope(installScope);
  const cleanSlot = normalizeSlotName(slot);
  if (cleanSlot === 'default') {
    const digest = createHash('sha256')
      .update(`cpkey:v1|${scope}|${accountId.trim()}|${anchorId}`, 'utf8')
      .digest('hex');
    return `cp:v1:${digest}`;
  }
  const digest = createHash('sha256')
    .update(`cpkey:v2|${scope}|${accountId.trim()}|${anchorId}|${cleanSlot}`, 'utf8')
    .digest('hex');
  return `cp:v2:${digest}`;
}

export function buildSlotIndexKey({ installScope, accountId, anchorId }) {
  validateTrustedPrincipal({ installScope, accountId, anchorId });
  const scope = canonicalizeInstallScope(installScope);
  const digest = createHash('sha256')
    .update(`cpslots:v2|${scope}|${accountId.trim()}|${anchorId}`, 'utf8')
    .digest('hex');
  return `cps:v2:${digest}`;
}

export function buildProjectIndexKey({ installScope, accountId, projectKey }) {
  if (typeof accountId !== 'string' || accountId.trim().length < 3) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid accountId');
  }
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  if (!isValidProjectKey(projectKey)) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid projectKey');
  }
  const scope = canonicalizeInstallScope(installScope);
  const digest = createHash('sha256')
    .update(
      `cpproj:v2|${scope}|${accountId.trim()}|${projectKey.trim().toUpperCase()}`,
      'utf8'
    )
    .digest('hex');
  return `cpp:v2:${digest}`;
}

export function buildConfluenceIndexKey({ installScope, accountId, pageId }) {
  if (typeof accountId !== 'string' || accountId.trim().length < 3) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid accountId');
  }
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  if (!isValidIssueId(String(pageId || ''))) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid Confluence pageId');
  }
  const scope = canonicalizeInstallScope(installScope);
  const digest = createHash('sha256')
    .update(
      `cpconf:v2|${scope}|${accountId.trim()}|${String(pageId).trim()}`,
      'utf8'
    )
    .digest('hex');
  return `cpc:v2:${digest}`;
}

export function buildEventPulseKey({ installScope, sourceKind, sourceId }) {
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  const cleanKind = sourceKind === 'confluence' ? 'confluence' : sourceKind === 'jira' ? 'jira' : '';
  if (!cleanKind) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid pulse sourceKind');
  }
  const cleanId = String(sourceId || '').trim();
  if (!isValidIssueId(cleanId)) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid numeric pulse sourceId');
  }
  const scope = canonicalizeInstallScope(installScope);
  const digest = createHash('sha256')
    .update(`cppulse:v1|${scope}|${cleanKind}|${cleanId}`, 'utf8')
    .digest('hex');
  return `cppulse:v1:${digest}`;
}

async function resolveDefaultKvs() {
  const mod = await import('@forge/kvs');
  return mod.kvs || mod.default?.kvs || mod.default;
}

export function createCheckpointStore({
  kvsClient = null,
  ttlMs = LIMITS.DEFAULT_TTL_MS,
  now = () => Date.now(),
} = {}) {
  async function getClient() {
    if (kvsClient) return kvsClient;
    return resolveDefaultKvs();
  }

  return {
    async get({ installScope, accountId, anchorId, slot = 'default' }) {
      const cleanSlot = normalizeSlotName(slot);
      const key = buildCheckpointKey({ installScope, accountId, anchorId, slot: cleanSlot });
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const record = await client.get(key);

      if (record === undefined || record === null) {
        return { snapshot: null, expired: false, corrupted: false, auditLog: [], slot: cleanSlot };
      }

      if (
        typeof record !== 'object' ||
        (record.recordVersion !== 1 && record.recordVersion !== 2) ||
        record.ownerHash !== expectedOwnerHash ||
        !isValidSnapshotShape(record.snapshot) ||
        record.snapshot.anchorId !== anchorId
      ) {
        return { snapshot: null, expired: false, corrupted: true, auditLog: [], slot: cleanSlot };
      }

      const expired = isSnapshotExpired(record.snapshot, now(), ttlMs);
      const auditLog = Array.isArray(record.auditLog) ? record.auditLog : [];
      return {
        snapshot: record.snapshot,
        expired,
        corrupted: false,
        auditLog,
        slot: cleanSlot,
      };
    },

    async save(
      { installScope, accountId, anchorId, slot = 'default', projectKey = null },
      snapshot,
      { auditEntry = null, previousAuditLog = [] } = {}
    ) {
      const cleanSlot = normalizeSlotName(slot);
      const key = buildCheckpointKey({ installScope, accountId, anchorId, slot: cleanSlot });
      if (!isValidSnapshotShape(snapshot) || snapshot.anchorId !== anchorId) {
        throw new StoreSecurityError(
          REASON_CODES.INVALID_BASELINE,
          'Refusing to persist malformed or mismatched snapshot'
        );
      }
      const ownerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();

      // Inspect previous snapshot (if any) to cleanly reconcile reverse Confluence page indexes
      const prevRecord = await client.get(key);
      const prevConfIds =
        prevRecord &&
        prevRecord.ownerHash === ownerHash &&
        Array.isArray(prevRecord.snapshot?.confluencePages)
          ? prevRecord.snapshot.confluencePages
              .map((p) => String(p?.id || ''))
              .filter((id) => isValidIssueId(id))
          : [];

      // Update per-issue slot directory (enforces MAX_SLOTS_PER_ISSUE)
      const slotIdxKey = buildSlotIndexKey({ installScope, accountId, anchorId });
      const existingSlotDir = await client.get(slotIdxKey);
      let slots =
        existingSlotDir &&
        existingSlotDir.ownerHash === ownerHash &&
        Array.isArray(existingSlotDir.slots)
          ? existingSlotDir.slots.filter((s) => s && typeof s.slot === 'string')
          : [];

      const alreadyHasSlot = slots.some((s) => s.slot === cleanSlot);
      if (!alreadyHasSlot && slots.length >= LIMITS.MAX_SLOTS_PER_ISSUE) {
        throw new StoreSecurityError(
          'SLOT_LIMIT_EXCEEDED',
          `Maximum of ${LIMITS.MAX_SLOTS_PER_ISSUE} named checkpoint slots reached for this issue`
        );
      }

      slots = slots.filter((s) => s.slot !== cleanSlot);
      slots.unshift({ slot: cleanSlot, capturedAt: snapshot.capturedAt });
      await client.set(slotIdxKey, { ownerHash, slots });

      const mergedAudit = Array.isArray(previousAuditLog) ? [...previousAuditLog] : [];
      if (auditEntry && typeof auditEntry === 'object') {
        mergedAudit.unshift(auditEntry);
      }
      const trimmedAudit = mergedAudit.slice(0, LIMITS.MAX_AUDIT_EVENTS);

      const record = {
        recordVersion: 2,
        ownerHash,
        slot: cleanSlot,
        snapshot,
        auditLog: trimmedAudit,
      };
      await client.set(key, record);

      // Update personal project index (stores numeric anchorId + slot + capturedAt ONLY — zero plaintext!)
      if (projectKey && isValidProjectKey(projectKey)) {
        const projKey = buildProjectIndexKey({ installScope, accountId, projectKey });
        const existingProj = await client.get(projKey);
        let items =
          existingProj &&
          existingProj.ownerHash === ownerHash &&
          Array.isArray(existingProj.items)
            ? existingProj.items.filter((it) => it && isValidIssueId(it.anchorId))
            : [];
        items = items.filter((it) => !(it.anchorId === anchorId && it.slot === cleanSlot));
        items.unshift({
          anchorId,
          slot: cleanSlot,
          capturedAt: snapshot.capturedAt,
        });
        await client.set(projKey, {
          ownerHash,
          items: items.slice(0, LIMITS.MAX_PROJECT_INDEX_ITEMS),
        });
      }

      // Maintain zero-plaintext reverse Confluence spec index (`cpc:v2:...`) for bidirectional Confluence Byline!
      const nextConfPages = Array.isArray(snapshot.confluencePages) ? snapshot.confluencePages : [];
      const nextConfMap = new Map(
        nextConfPages
          .filter((p) => p && isValidIssueId(String(p.id || '')))
          .map((p) => [String(p.id), p.versionNumber])
      );

      for (const oldPageId of prevConfIds) {
        if (!nextConfMap.has(oldPageId)) {
          const cKey = buildConfluenceIndexKey({ installScope, accountId, pageId: oldPageId });
          const cRec = await client.get(cKey);
          if (cRec && cRec.ownerHash === ownerHash && Array.isArray(cRec.items)) {
            const kept = cRec.items.filter(
              (it) => !(it.anchorId === anchorId && it.slot === cleanSlot)
            );
            if (kept.length === 0) await client.delete(cKey);
            else await client.set(cKey, { ownerHash, items: kept });
          }
        }
      }

      for (const [pageId, capturedVersionNumber] of nextConfMap.entries()) {
        const cKey = buildConfluenceIndexKey({ installScope, accountId, pageId });
        const cRec = await client.get(cKey);
        let cItems =
          cRec && cRec.ownerHash === ownerHash && Array.isArray(cRec.items)
            ? cRec.items.filter((it) => it && isValidIssueId(it.anchorId))
            : [];
        cItems = cItems.filter((it) => !(it.anchorId === anchorId && it.slot === cleanSlot));
        cItems.unshift({
          anchorId,
          slot: cleanSlot,
          capturedVersionNumber,
          capturedAt: snapshot.capturedAt,
        });
        await client.set(cKey, {
          ownerHash,
          items: cItems.slice(0, LIMITS.MAX_PROJECT_INDEX_ITEMS),
        });
      }

      return { savedAt: snapshot.capturedAt, slot: cleanSlot };
    },

    async appendAuditEvent({ installScope, accountId, anchorId, slot = 'default' }, auditEntry) {
      if (!auditEntry || typeof auditEntry !== 'object') return;
      const cleanSlot = normalizeSlotName(slot);
      const key = buildCheckpointKey({ installScope, accountId, anchorId, slot: cleanSlot });
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const record = await client.get(key);
      if (
        !record ||
        record.ownerHash !== expectedOwnerHash ||
        !isValidSnapshotShape(record.snapshot)
      ) {
        return;
      }
      const existingLog = Array.isArray(record.auditLog) ? record.auditLog : [];
      await client.set(key, {
        ...record,
        recordVersion: 2,
        auditLog: [auditEntry, ...existingLog].slice(0, LIMITS.MAX_AUDIT_EVENTS),
      });
    },

    async listIssueSlots({ installScope, accountId, anchorId }) {
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const slotIdxKey = buildSlotIndexKey({ installScope, accountId, anchorId });
      const dir = await client.get(slotIdxKey);
      if (!dir || dir.ownerHash !== expectedOwnerHash || !Array.isArray(dir.slots)) {
        // Fallback check for legacy v1 default key
        const defaultRec = await this.get({ installScope, accountId, anchorId, slot: 'default' });
        if (defaultRec.snapshot) {
          return [{ slot: 'default', capturedAt: defaultRec.snapshot.capturedAt }];
        }
        return [];
      }
      return dir.slots;
    },

    async listProjectItems({ installScope, accountId, projectKey }) {
      if (!isValidProjectKey(projectKey)) return [];
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const projKey = buildProjectIndexKey({ installScope, accountId, projectKey });
      const projRec = await client.get(projKey);
      if (!projRec || projRec.ownerHash !== expectedOwnerHash || !Array.isArray(projRec.items)) {
        return [];
      }
      return projRec.items.filter(
        (it) => it && isValidIssueId(it.anchorId) && typeof it.slot === 'string'
      );
    },

    async listConfluenceImpactItems({ installScope, accountId, pageId }) {
      if (!isValidIssueId(String(pageId || ''))) return [];
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const cKey = buildConfluenceIndexKey({
        installScope,
        accountId,
        pageId: String(pageId).trim(),
      });
      const cRec = await client.get(cKey);
      if (!cRec || cRec.ownerHash !== expectedOwnerHash || !Array.isArray(cRec.items)) {
        return [];
      }
      return cRec.items.filter(
        (it) => it && isValidIssueId(it.anchorId) && typeof it.slot === 'string'
      );
    },

    async remove({ installScope, accountId, anchorId, slot = 'default', projectKey = null }) {
      const cleanSlot = normalizeSlotName(slot);
      const key = buildCheckpointKey({ installScope, accountId, anchorId, slot: cleanSlot });
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const existingRec = await client.get(key);
      await client.delete(key);

      if (
        existingRec &&
        existingRec.ownerHash === expectedOwnerHash &&
        Array.isArray(existingRec.snapshot?.confluencePages)
      ) {
        for (const pg of existingRec.snapshot.confluencePages) {
          const pid = String(pg?.id || '');
          if (!isValidIssueId(pid)) continue;
          const cKey = buildConfluenceIndexKey({ installScope, accountId, pageId: pid });
          const cRec = await client.get(cKey);
          if (cRec && cRec.ownerHash === expectedOwnerHash && Array.isArray(cRec.items)) {
            const kept = cRec.items.filter(
              (it) => !(it.anchorId === anchorId && it.slot === cleanSlot)
            );
            if (kept.length === 0) await client.delete(cKey);
            else await client.set(cKey, { ownerHash: expectedOwnerHash, items: kept });
          }
        }
      }

      const slotIdxKey = buildSlotIndexKey({ installScope, accountId, anchorId });
      const dir = await client.get(slotIdxKey);
      if (dir && dir.ownerHash === expectedOwnerHash && Array.isArray(dir.slots)) {
        const remaining = dir.slots.filter((s) => s.slot !== cleanSlot);
        if (remaining.length === 0) {
          await client.delete(slotIdxKey);
        } else {
          await client.set(slotIdxKey, { ownerHash: expectedOwnerHash, slots: remaining });
        }
      }

      if (projectKey && isValidProjectKey(projectKey)) {
        const projKey = buildProjectIndexKey({ installScope, accountId, projectKey });
        const projRec = await client.get(projKey);
        if (projRec && projRec.ownerHash === expectedOwnerHash && Array.isArray(projRec.items)) {
          const remainingItems = projRec.items.filter(
            (it) => !(it.anchorId === anchorId && it.slot === cleanSlot)
          );
          await client.set(projKey, { ownerHash: expectedOwnerHash, items: remainingItems });
        }
      }

      return { deleted: true, slot: cleanSlot };
    },

    async recordPlatformEventPulse({
      installScope,
      sourceKind,
      sourceId,
      versionNumber = null,
      eventAt = null,
    }) {
      const key = buildEventPulseKey({ installScope, sourceKind, sourceId });
      const client = await getClient();
      const prev = await client.get(key);
      const safeAt =
        typeof eventAt === 'string' && Number.isFinite(Date.parse(eventAt))
          ? eventAt
          : new Date(now()).toISOString();
      const prevCount =
        prev && typeof prev.eventCount === 'number' && Number.isFinite(prev.eventCount)
          ? prev.eventCount
          : 0;
      const nextPulse = {
        schema: 1,
        sourceKind: sourceKind === 'confluence' ? 'confluence' : 'jira',
        lastEventAt: safeAt,
        eventCount: prevCount + 1,
        ...(Number.isInteger(versionNumber) && versionNumber > 0 ? { versionNumber } : {}),
      };
      await client.set(key, nextPulse);
      return nextPulse;
    },

    async getPlatformEventPulses({ installScope, targets = [] }) {
      if (
        typeof installScope !== 'string' ||
        installScope.trim().length < 2 ||
        !Array.isArray(targets) ||
        targets.length === 0
      ) {
        return [];
      }
      const client = await getClient();
      const dedup = new Map();
      for (const t of targets) {
        if (!t) continue;
        const kind = t.sourceKind === 'confluence' ? 'confluence' : t.sourceKind === 'jira' ? 'jira' : '';
        const sid = String(t.sourceId || '').trim();
        if (!kind || !isValidIssueId(sid)) continue;
        dedup.set(`${kind}:${sid}`, { sourceKind: kind, sourceId: sid });
      }
      const uniqueTargets = Array.from(dedup.values()).slice(0, 32);
      const pulses = await Promise.all(
        uniqueTargets.map(async (target) => {
          const key = buildEventPulseKey({
            installScope,
            sourceKind: target.sourceKind,
            sourceId: target.sourceId,
          });
          const rec = await client.get(key);
          if (!rec || rec.schema !== 1 || typeof rec.lastEventAt !== 'string') {
            return null;
          }
          return {
            sourceKind: target.sourceKind,
            sourceId: target.sourceId,
            lastEventAt: rec.lastEventAt,
            eventCount: Number.isFinite(rec.eventCount) ? rec.eventCount : 1,
            ...(Number.isInteger(rec.versionNumber) ? { versionNumber: rec.versionNumber } : {}),
          };
        })
      );
      return pulses.filter(Boolean);
    },
  };
}
