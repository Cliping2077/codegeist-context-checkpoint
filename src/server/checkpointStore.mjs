// Forge KVS store — Multiplayer Team-Shared + Personal Zero-Trust Cryptographic Ledger:
// - Personal draft slots (`default`, `personal-*`): strictly owner-isolated (`installScope + accountId + anchorId + slot`)
// - Team workflow slots (`coding-agent`, `pre-pr`, `qa-handoff`, `release`, etc.): shared per work item (`installScope + anchorId + slot`)
//   so Engineers, Tech Leads, QA, PR Reviewers, and PMs share one deterministic source of truth while EVERY read
//   still verifies live Jira & Confluence permissions strictly via the caller's `api.asUser()`!
// - Site-wide zero-plaintext reverse indexes for Jira Workflow Gates (`cpsi:v3`), Confluence Blast-Radius Byline (`cpci:v3`),
//   and Project Context Drift Radar (`cppi:v3`) — storing ONLY numeric entity IDs, slot names, owner digests, and timestamps.
// - Monotonic async event-pulse ledger (`cppulse:v1`) immune to out-of-order Forge event delivery.
// - Enforced `< 200 KiB` KVS payload size guard and 30-day read-time TTL.
import { createHash } from 'node:crypto';
import {
  isValidIssueId,
  isValidSnapshotShape,
  isSnapshotExpired,
  normalizeSlotName,
  LIMITS,
  REASON_CODES,
} from '../core/checkpoint.mjs';

const MAX_KVS_VALUE_BYTES = 200_000; // Strictly under Forge KVS 240 KiB hard ceiling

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

export function canonicalizeInstallScope(installScope) {
  if (typeof installScope !== 'string') return '';
  const trimmed = installScope.trim();
  if (!trimmed) return '';
  const match = SITE_UUID_SUFFIX.exec(trimmed);
  return match ? match[1].toLowerCase() : trimmed;
}

export function isTeamSharedSlot(slot) {
  const clean = normalizeSlotName(slot);
  if (clean === 'default' || clean.startsWith('personal')) {
    return false;
  }
  return true;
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
  if (isTeamSharedSlot(cleanSlot)) {
    const digest = createHash('sha256')
      .update(`cpteam:v3|${scope}|${anchorId}|${cleanSlot}`, 'utf8')
      .digest('hex');
    return `cpt:v3:${digest}`;
  }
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

export function buildSiteIssueIndexKey({ installScope, anchorId }) {
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  if (!isValidIssueId(String(anchorId || ''))) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid anchorId');
  }
  const scope = canonicalizeInstallScope(installScope);
  const digest = createHash('sha256')
    .update(`cpsiteissue:v3|${scope}|${String(anchorId).trim()}`, 'utf8')
    .digest('hex');
  return `cpsi:v3:${digest}`;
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

export function buildSiteProjectIndexKey({ installScope, projectKey }) {
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  if (!isValidProjectKey(projectKey)) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid projectKey');
  }
  const scope = canonicalizeInstallScope(installScope);
  const digest = createHash('sha256')
    .update(`cpsiteproj:v3|${scope}|${projectKey.trim().toUpperCase()}`, 'utf8')
    .digest('hex');
  return `cppi:v3:${digest}`;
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

export function buildSiteConfluenceIndexKey({ installScope, pageId }) {
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  if (!isValidIssueId(String(pageId || ''))) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid Confluence pageId');
  }
  const scope = canonicalizeInstallScope(installScope);
  const digest = createHash('sha256')
    .update(`cpsiteconf:v3|${scope}|${String(pageId).trim()}`, 'utf8')
    .digest('hex');
  return `cpci:v3:${digest}`;
}

export function buildSiteIssueShardPrefix({ installScope, anchorId }) {
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  if (!isValidIssueId(String(anchorId || ''))) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid anchorId');
  }
  const scope = canonicalizeInstallScope(installScope);
  const prefixHash = createHash('sha256')
    .update(`cpsi3|${scope}|${String(anchorId).trim()}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
  return `cpsi3:${prefixHash}:`;
}

export function buildSiteIssueShardKey({ installScope, anchorId, slot }) {
  const prefix = buildSiteIssueShardPrefix({ installScope, anchorId });
  const cleanSlot = normalizeSlotName(slot);
  const slotHash = createHash('sha256').update(`slot|${cleanSlot}`, 'utf8').digest('hex').slice(0, 24);
  return `${prefix}${slotHash}`;
}

export function buildSiteProjectShardPrefix({ installScope, projectKey }) {
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  if (!isValidProjectKey(projectKey)) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid projectKey');
  }
  const scope = canonicalizeInstallScope(installScope);
  const prefixHash = createHash('sha256')
    .update(`cppi3|${scope}|${projectKey.trim().toUpperCase()}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
  return `cppi3:${prefixHash}:`;
}

export function buildSiteProjectShardKey({ installScope, projectKey, anchorId, slot }) {
  const prefix = buildSiteProjectShardPrefix({ installScope, projectKey });
  const cleanSlot = normalizeSlotName(slot);
  const itemHash = createHash('sha256')
    .update(`item|${String(anchorId).trim()}|${cleanSlot}`, 'utf8')
    .digest('hex')
    .slice(0, 24);
  return `${prefix}${itemHash}`;
}

export function buildSiteConfluenceShardPrefix({ installScope, pageId }) {
  if (typeof installScope !== 'string' || installScope.trim().length < 2) {
    throw new StoreSecurityError(REASON_CODES.UNTRUSTED_CONTEXT, 'Invalid installScope');
  }
  if (!isValidIssueId(String(pageId || ''))) {
    throw new StoreSecurityError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid Confluence pageId');
  }
  const scope = canonicalizeInstallScope(installScope);
  const prefixHash = createHash('sha256')
    .update(`cpci3|${scope}|${String(pageId).trim()}`, 'utf8')
    .digest('hex')
    .slice(0, 32);
  return `cpci3:${prefixHash}:`;
}

export function buildSiteConfluenceShardKey({ installScope, pageId, anchorId, slot }) {
  const prefix = buildSiteConfluenceShardPrefix({ installScope, pageId });
  const cleanSlot = normalizeSlotName(slot);
  const itemHash = createHash('sha256')
    .update(`item|${String(anchorId).trim()}|${cleanSlot}`, 'utf8')
    .digest('hex')
    .slice(0, 24);
  return `${prefix}${itemHash}`;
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

function assertKvsRecordWithinLimit(value) {
  const bytes = Buffer.byteLength(JSON.stringify(value), 'utf8');
  if (bytes > MAX_KVS_VALUE_BYTES) {
    throw new StoreSecurityError(
      REASON_CODES.FIELD_SIZE_EXCEEDED,
      `KVS payload (${bytes} bytes) exceeds safe 200 KiB limit`
    );
  }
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
  const keyMutexChains = new Map();

  async function withKeyMutex(lockKey, fn) {
    const prev = keyMutexChains.get(lockKey) || Promise.resolve();
    let release;
    const next = new Promise((resolve) => {
      release = resolve;
    });
    const chained = prev.then(() => next, () => next);
    keyMutexChains.set(lockKey, chained);
    try {
      await prev;
      return await fn();
    } finally {
      release();
      if (keyMutexChains.get(lockKey) === chained) {
        keyMutexChains.delete(lockKey);
      }
    }
  }

  async function getClient() {
    if (kvsClient) return kvsClient;
    return resolveDefaultKvs();
  }

  async function queryShardedPrefix(client, prefix, maxItems = LIMITS.MAX_PROJECT_INDEX_ITEMS) {
    if (typeof client?.query !== 'function') return [];
    const fetchCap = Math.max(maxItems, 100);
    const collected = [];
    let cursor = null;
    while (collected.length < fetchCap) {
      const pageLimit = Math.min(20, fetchCap - collected.length);
      let builder = client
        .query()
        .where('key', { condition: 'BEGINS_WITH', values: [prefix] })
        .limit(pageLimit);
      if (cursor && typeof builder.cursor === 'function') {
        builder = builder.cursor(cursor);
      }
      const page = await builder.getMany();
      const rows = Array.isArray(page?.results) ? page.results : [];
      for (const row of rows) {
        if (row && row.value && typeof row.value === 'object') {
          collected.push(row.value);
        }
      }
      if (!page?.nextCursor || rows.length === 0) {
        break;
      }
      cursor = page.nextCursor;
    }
    collected.sort((a, b) => {
      const ta = typeof a.capturedAt === 'string' ? a.capturedAt : '';
      const tb = typeof b.capturedAt === 'string' ? b.capturedAt : '';
      return tb.localeCompare(ta);
    });
    return collected.slice(0, maxItems);
  }

  async function readSiteIssueTeamLocks(client, { installScope, anchorId, siteHash }) {
    const dedup = new Map();
    if (typeof client?.query === 'function') {
      const prefix = buildSiteIssueShardPrefix({ installScope, anchorId });
      const sharded = await queryShardedPrefix(client, prefix, LIMITS.MAX_SLOTS_PER_ISSUE * 2);
      for (const l of sharded) {
        if (
          l &&
          l.siteHash === siteHash &&
          l.scopeMode === 'team' &&
          typeof l.slot === 'string' &&
          typeof l.storageKey === 'string'
        ) {
          dedup.set(l.storageKey, l);
        }
      }
    }
    const siteIssueKey = buildSiteIssueIndexKey({ installScope, anchorId });
    const siteDir = await client.get(siteIssueKey);
    const legacyLocks =
      siteDir && siteDir.siteHash === siteHash && Array.isArray(siteDir.locks)
        ? siteDir.locks
        : [];
    for (const l of legacyLocks) {
      if (
        l &&
        l.scopeMode === 'team' &&
        typeof l.slot === 'string' &&
        typeof l.storageKey === 'string' &&
        !dedup.has(l.storageKey)
      ) {
        dedup.set(l.storageKey, l);
      }
    }
    return Array.from(dedup.values());
  }

  function validateStoredRecord(record, { anchorId, expectedOwnerHash = null, teamShared = false }) {
    if (record === undefined || record === null) {
      return { empty: true };
    }
    if (
      typeof record !== 'object' ||
      (record.recordVersion !== 1 && record.recordVersion !== 2 && record.recordVersion !== 3) ||
      !isValidSnapshotShape(record.snapshot) ||
      record.snapshot.anchorId !== anchorId
    ) {
      return { corrupted: true };
    }
    if (!teamShared && expectedOwnerHash && record.ownerHash !== expectedOwnerHash) {
      return { corrupted: true };
    }
    if (teamShared && typeof record.ownerHash !== 'string') {
      return { corrupted: true };
    }
    return { valid: true };
  }

  return {
    async get({ installScope, accountId, anchorId, slot = 'default' }) {
      const cleanSlot = normalizeSlotName(slot);
      const teamShared = isTeamSharedSlot(cleanSlot);
      const key = buildCheckpointKey({ installScope, accountId, anchorId, slot: cleanSlot });
      const callerOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const record = await client.get(key);

      const checkRes = validateStoredRecord(record, {
        anchorId,
        expectedOwnerHash: callerOwnerHash,
        teamShared,
      });

      if (checkRes.empty) {
        return {
          snapshot: null,
          expired: false,
          corrupted: false,
          auditLog: [],
          slot: cleanSlot,
          scopeMode: teamShared ? 'team' : 'personal',
        };
      }
      if (checkRes.corrupted) {
        return {
          snapshot: null,
          expired: false,
          corrupted: true,
          auditLog: [],
          slot: cleanSlot,
          scopeMode: teamShared ? 'team' : 'personal',
        };
      }

      const expired = isSnapshotExpired(record.snapshot, now(), ttlMs);
      const auditLog = Array.isArray(record.auditLog) ? record.auditLog : [];
      return {
        snapshot: record.snapshot,
        expired,
        corrupted: false,
        auditLog,
        slot: cleanSlot,
        scopeMode: teamShared ? 'team' : 'personal',
        capturedByCaller: record.ownerHash === callerOwnerHash,
        ownerShortHash: typeof record.ownerHash === 'string' ? record.ownerHash.slice(0, 8) : null,
      };
    },

    async getByStorageEntry({ installScope, anchorId, storageKey, expectedOwnerHash = null }) {
      if (
        typeof storageKey !== 'string' ||
        !/^cp[t]?:v[123]:[a-f0-9]{64}$/.test(storageKey) ||
        !isValidIssueId(String(anchorId || ''))
      ) {
        return { snapshot: null, expired: false, corrupted: true, auditLog: [] };
      }
      void installScope;
      const client = await getClient();
      const record = await client.get(storageKey);
      const isTeamKey = storageKey.startsWith('cpt:');
      const checkRes = validateStoredRecord(record, {
        anchorId: String(anchorId),
        expectedOwnerHash: isTeamKey ? null : expectedOwnerHash,
        teamShared: isTeamKey,
      });
      if (checkRes.empty) {
        return { snapshot: null, expired: false, corrupted: false, auditLog: [] };
      }
      if (checkRes.corrupted) {
        return { snapshot: null, expired: false, corrupted: true, auditLog: [] };
      }
      return {
        snapshot: record.snapshot,
        expired: isSnapshotExpired(record.snapshot, now(), ttlMs),
        corrupted: false,
        auditLog: Array.isArray(record.auditLog) ? record.auditLog : [],
        slot: record.slot || 'default',
        scopeMode: isTeamKey ? 'team' : 'personal',
        ownerHash: record.ownerHash,
      };
    },

    async save(
      { installScope, accountId, anchorId, slot = 'default', projectKey = null },
      snapshot,
      { auditEntry = null, previousAuditLog = [] } = {}
    ) {
      const cleanSlot = normalizeSlotName(slot);
      const teamShared = isTeamSharedSlot(cleanSlot);
      const key = buildCheckpointKey({ installScope, accountId, anchorId, slot: cleanSlot });
      if (!isValidSnapshotShape(snapshot) || snapshot.anchorId !== anchorId) {
        throw new StoreSecurityError(
          REASON_CODES.INVALID_BASELINE,
          'Refusing to persist malformed or mismatched snapshot'
        );
      }
      const ownerHash = computeOwnerHash(installScope, accountId);
      const siteHash = computeOwnerHash(installScope, '__site__');
      const client = await getClient();

      const prevRecord = await client.get(key);
      const prevConfIds =
        prevRecord &&
        (teamShared || prevRecord.ownerHash === ownerHash) &&
        Array.isArray(prevRecord.snapshot?.confluencePages)
          ? prevRecord.snapshot.confluencePages
              .map((p) => String(p?.id || ''))
              .filter((id) => isValidIssueId(id))
          : [];

      // 1. Pre-check MAX_SLOTS_PER_ISSUE and persist primary zero-plaintext snapshot record FIRST
      //    (so a failed size check or KVS error can NEVER leave a dangling index shard!)
      const slotIdxKey = buildSlotIndexKey({ installScope, accountId, anchorId });
      const siteIssueKey = buildSiteIssueIndexKey({ installScope, anchorId });
      const supportsShardedQuery = typeof client.query === 'function';

      const mergedAudit = Array.isArray(previousAuditLog) ? [...previousAuditLog] : [];
      if (auditEntry && typeof auditEntry === 'object') {
        mergedAudit.unshift(auditEntry);
      }
      const trimmedAudit = mergedAudit.slice(0, LIMITS.MAX_AUDIT_EVENTS);

      const hasValidProject = Boolean(projectKey && isValidProjectKey(projectKey));
      const projectRefKeys = hasValidProject
        ? teamShared
          ? [
              buildSiteProjectShardKey({ installScope, projectKey, anchorId, slot: cleanSlot }),
              buildSiteProjectIndexKey({ installScope, projectKey }),
            ]
          : [buildProjectIndexKey({ installScope, accountId, projectKey })]
        : Array.isArray(prevRecord?.projectRefKeys)
        ? prevRecord.projectRefKeys
        : [];

      const record = {
        recordVersion: 3,
        ownerHash,
        scopeMode: teamShared ? 'team' : 'personal',
        slot: cleanSlot,
        ...(projectRefKeys.length > 0 ? { projectRefKeys } : {}),
        snapshot,
        auditLog: trimmedAudit,
      };
      assertKvsRecordWithinLimit(record);

      await withKeyMutex(`issue-slots:${canonicalizeInstallScope(installScope)}:${anchorId}`, async () => {
        const existingSlotDir = await client.get(slotIdxKey);
        let personalSlots =
          existingSlotDir &&
          existingSlotDir.ownerHash === ownerHash &&
          Array.isArray(existingSlotDir.slots)
            ? existingSlotDir.slots.filter(
                (s) => s && typeof s.slot === 'string' && !isTeamSharedSlot(s.slot)
              )
            : [];

        const curSiteLocks = await readSiteIssueTeamLocks(client, {
          installScope,
          anchorId,
          siteHash,
        });
        const teamSlotNames = new Set(curSiteLocks.map((l) => l.slot));
        const personalSlotNames = new Set(personalSlots.map((s) => s.slot));
        const alreadyExists = teamShared
          ? teamSlotNames.has(cleanSlot)
          : personalSlotNames.has(cleanSlot);

        if (
          !alreadyExists &&
          teamSlotNames.size + personalSlotNames.size >= LIMITS.MAX_SLOTS_PER_ISSUE
        ) {
          throw new StoreSecurityError(
            'SLOT_LIMIT_EXCEEDED',
            `Maximum of ${LIMITS.MAX_SLOTS_PER_ISSUE} named checkpoint slots reached for this issue`
          );
        }

        // Write primary snapshot record BEFORE updating secondary slot/project/Confluence indexes
        await client.set(key, record);

        if (!teamShared) {
          await withKeyMutex(slotIdxKey, async () => {
            personalSlots = personalSlots.filter((s) => s.slot !== cleanSlot);
            personalSlots.unshift({
              slot: cleanSlot,
              capturedAt: snapshot.capturedAt,
              scopeMode: 'personal',
            });
            await client.set(slotIdxKey, { ownerHash, slots: personalSlots });
          });
        } else if (supportsShardedQuery) {
          const shardKey = buildSiteIssueShardKey({
            installScope,
            anchorId,
            slot: cleanSlot,
          });
          await client.set(shardKey, {
            siteHash,
            slot: cleanSlot,
            storageKey: key,
            scopeMode: 'team',
            ownerHash,
            capturedAt: snapshot.capturedAt,
          });
        } else {
          await withKeyMutex(siteIssueKey, async () => {
            const existingSiteIssue = await client.get(siteIssueKey);
            let siteLocks =
              existingSiteIssue &&
              existingSiteIssue.siteHash === siteHash &&
              Array.isArray(existingSiteIssue.locks)
                ? existingSiteIssue.locks.filter(
                    (l) =>
                      l &&
                      l.scopeMode === 'team' &&
                      typeof l.slot === 'string' &&
                      typeof l.storageKey === 'string'
                  )
                : [];
            siteLocks = siteLocks.filter((l) => l.storageKey !== key && l.slot !== cleanSlot);
            siteLocks.unshift({
              slot: cleanSlot,
              storageKey: key,
              scopeMode: 'team',
              ownerHash,
              capturedAt: snapshot.capturedAt,
            });
            await client.set(siteIssueKey, {
              siteHash,
              locks: siteLocks.slice(0, LIMITS.MAX_SLOTS_PER_ISSUE * 2),
            });
          });
        }
      });

      // 3. Update project radar index (strictly partitioned: team slots -> site index ONLY; personal slots -> personal index ONLY)
      if (projectKey && isValidProjectKey(projectKey)) {
        if (!teamShared) {
          const projKey = buildProjectIndexKey({ installScope, accountId, projectKey });
          await withKeyMutex(projKey, async () => {
            const existingProj = await client.get(projKey);
            let items =
              existingProj &&
              existingProj.ownerHash === ownerHash &&
              Array.isArray(existingProj.items)
                ? existingProj.items.filter(
                    (it) => it && isValidIssueId(it.anchorId) && !isTeamSharedSlot(it.slot)
                  )
                : [];
            items = items.filter((it) => !(it.anchorId === anchorId && it.slot === cleanSlot));
            items.unshift({
              anchorId,
              slot: cleanSlot,
              storageKey: key,
              scopeMode: 'personal',
              ownerHash,
              capturedAt: snapshot.capturedAt,
            });
            await client.set(projKey, {
              ownerHash,
              items: items.slice(0, LIMITS.MAX_PROJECT_INDEX_ITEMS),
            });
          });
        } else if (supportsShardedQuery) {
          const projShardKey = buildSiteProjectShardKey({
            installScope,
            projectKey,
            anchorId,
            slot: cleanSlot,
          });
          await client.set(projShardKey, {
            siteHash,
            anchorId,
            slot: cleanSlot,
            storageKey: key,
            scopeMode: 'team',
            ownerHash,
            capturedAt: snapshot.capturedAt,
          });
        } else {
          const siteProjKey = buildSiteProjectIndexKey({ installScope, projectKey });
          await withKeyMutex(siteProjKey, async () => {
            const existingSiteProj = await client.get(siteProjKey);
            let siteProjItems =
              existingSiteProj &&
              existingSiteProj.siteHash === siteHash &&
              Array.isArray(existingSiteProj.items)
                ? existingSiteProj.items.filter(
                    (it) =>
                      it &&
                      it.scopeMode === 'team' &&
                      isValidIssueId(it.anchorId) &&
                      typeof it.storageKey === 'string'
                  )
                : [];
            siteProjItems = siteProjItems.filter((it) => it.storageKey !== key);
            siteProjItems.unshift({
              anchorId,
              slot: cleanSlot,
              storageKey: key,
              scopeMode: 'team',
              ownerHash,
              capturedAt: snapshot.capturedAt,
            });
            await client.set(siteProjKey, {
              siteHash,
              items: siteProjItems.slice(0, LIMITS.MAX_PROJECT_INDEX_ITEMS),
            });
          });
        }
      }

      // 4. Maintain zero-plaintext reverse Confluence spec index (strictly partitioned: team -> site ONLY; personal -> personal ONLY)
      const nextConfPages = Array.isArray(snapshot.confluencePages) ? snapshot.confluencePages : [];
      const nextConfMap = new Map(
        nextConfPages
          .filter((p) => p && isValidIssueId(String(p.id || '')))
          .map((p) => [String(p.id), p.versionNumber])
      );

      for (const oldPageId of prevConfIds) {
        if (!nextConfMap.has(oldPageId)) {
          if (!teamShared) {
            const cKey = buildConfluenceIndexKey({ installScope, accountId, pageId: oldPageId });
            await withKeyMutex(cKey, async () => {
              const cRec = await client.get(cKey);
              if (cRec && cRec.ownerHash === ownerHash && Array.isArray(cRec.items)) {
                const kept = cRec.items.filter(
                  (it) =>
                    !isTeamSharedSlot(it.slot) &&
                    !(it.anchorId === anchorId && it.slot === cleanSlot)
                );
                if (kept.length === 0) await client.delete(cKey);
                else await client.set(cKey, { ownerHash, items: kept });
              }
            });
          } else {
            if (supportsShardedQuery) {
              const confShardKey = buildSiteConfluenceShardKey({
                installScope,
                pageId: oldPageId,
                anchorId,
                slot: cleanSlot,
              });
              await client.delete(confShardKey);
            }
            const scKey = buildSiteConfluenceIndexKey({ installScope, pageId: oldPageId });
            await withKeyMutex(scKey, async () => {
              const scRec = await client.get(scKey);
              if (scRec && scRec.siteHash === siteHash && Array.isArray(scRec.items)) {
                const keptSite = scRec.items.filter((it) => it.storageKey !== key);
                if (keptSite.length === 0) await client.delete(scKey);
                else await client.set(scKey, { siteHash, items: keptSite });
              }
            });
          }
        }
      }

      for (const [pageId, capturedVersionNumber] of nextConfMap.entries()) {
        if (!teamShared) {
          const cKey = buildConfluenceIndexKey({ installScope, accountId, pageId });
          await withKeyMutex(cKey, async () => {
            const cRec = await client.get(cKey);
            let cItems =
              cRec && cRec.ownerHash === ownerHash && Array.isArray(cRec.items)
                ? cRec.items.filter(
                    (it) => it && isValidIssueId(it.anchorId) && !isTeamSharedSlot(it.slot)
                  )
                : [];
            cItems = cItems.filter((it) => !(it.anchorId === anchorId && it.slot === cleanSlot));
            cItems.unshift({
              anchorId,
              slot: cleanSlot,
              storageKey: key,
              scopeMode: 'personal',
              ownerHash,
              capturedVersionNumber,
              capturedAt: snapshot.capturedAt,
            });
            await client.set(cKey, {
              ownerHash,
              items: cItems.slice(0, LIMITS.MAX_PROJECT_INDEX_ITEMS),
            });
          });
        } else if (supportsShardedQuery) {
          const confShardKey = buildSiteConfluenceShardKey({
            installScope,
            pageId,
            anchorId,
            slot: cleanSlot,
          });
          await client.set(confShardKey, {
            siteHash,
            anchorId,
            slot: cleanSlot,
            storageKey: key,
            scopeMode: 'team',
            ownerHash,
            capturedVersionNumber,
            capturedAt: snapshot.capturedAt,
          });
        } else {
          const scKey = buildSiteConfluenceIndexKey({ installScope, pageId });
          await withKeyMutex(scKey, async () => {
            const scRec = await client.get(scKey);
            let scItems =
              scRec && scRec.siteHash === siteHash && Array.isArray(scRec.items)
                ? scRec.items.filter(
                    (it) =>
                      it &&
                      it.scopeMode === 'team' &&
                      isValidIssueId(it.anchorId) &&
                      typeof it.storageKey === 'string'
                  )
                : [];
            scItems = scItems.filter((it) => it.storageKey !== key);
            scItems.unshift({
              anchorId,
              slot: cleanSlot,
              storageKey: key,
              scopeMode: 'team',
              ownerHash,
              capturedVersionNumber,
              capturedAt: snapshot.capturedAt,
            });
            await client.set(scKey, {
              siteHash,
              items: scItems.slice(0, LIMITS.MAX_PROJECT_INDEX_ITEMS),
            });
          });
        }
      }

      return {
        savedAt: snapshot.capturedAt,
        slot: cleanSlot,
        scopeMode: teamShared ? 'team' : 'personal',
      };
    },

    async appendAuditEvent({ installScope, accountId, anchorId, slot = 'default' }, auditEntry) {
      if (!auditEntry || typeof auditEntry !== 'object') return;
      const cleanSlot = normalizeSlotName(slot);
      const teamShared = isTeamSharedSlot(cleanSlot);
      const key = buildCheckpointKey({ installScope, accountId, anchorId, slot: cleanSlot });
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      await withKeyMutex(key, async () => {
        const record = await client.get(key);
        if (
          !record ||
          (!teamShared && record.ownerHash !== expectedOwnerHash) ||
          !isValidSnapshotShape(record.snapshot)
        ) {
          return;
        }
        const existingLog = Array.isArray(record.auditLog) ? record.auditLog : [];
        const updated = {
          ...record,
          recordVersion: 3,
          auditLog: [auditEntry, ...existingLog].slice(0, LIMITS.MAX_AUDIT_EVENTS),
        };
        assertKvsRecordWithinLimit(updated);
        await client.set(key, updated);
      });
    },

    async listIssueSlots({ installScope, accountId, anchorId }) {
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const siteHash = computeOwnerHash(installScope, '__site__');
      const client = await getClient();

      const slotIdxKey = buildSlotIndexKey({ installScope, accountId, anchorId });
      const dir = await client.get(slotIdxKey);
      const personalSlots =
        dir && dir.ownerHash === expectedOwnerHash && Array.isArray(dir.slots)
          ? dir.slots.filter((s) => s && typeof s.slot === 'string' && !isTeamSharedSlot(s.slot))
          : [];

      const siteLocks = await readSiteIssueTeamLocks(client, {
        installScope,
        anchorId,
        siteHash,
      });
      const teamSlots = siteLocks.map((l) => ({
        slot: l.slot,
        capturedAt: l.capturedAt,
        scopeMode: 'team',
      }));

      const mergedBySlot = new Map();
      for (const s of [...teamSlots, ...personalSlots]) {
        if (s && typeof s.slot === 'string' && !mergedBySlot.has(s.slot)) {
          mergedBySlot.set(s.slot, s);
        }
      }

      if (mergedBySlot.size === 0) {
        const defaultRec = await this.get({ installScope, accountId, anchorId, slot: 'default' });
        if (defaultRec.snapshot) {
          return [{ slot: 'default', capturedAt: defaultRec.snapshot.capturedAt, scopeMode: 'personal' }];
        }
        return [];
      }
      return Array.from(mergedBySlot.values());
    },

    async listTeamIssueLocks({ installScope, anchorId }) {
      const siteHash = computeOwnerHash(installScope, '__site__');
      const client = await getClient();
      return readSiteIssueTeamLocks(client, { installScope, anchorId, siteHash });
    },

    async listAllActiveIssueLocks({ installScope, accountId, anchorId }) {
      const siteHash = computeOwnerHash(installScope, '__site__');
      const callerOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const teamLocks = await readSiteIssueTeamLocks(client, {
        installScope,
        anchorId,
        siteHash,
      });
      // Actor-deterministic workflow gate: when team-shared locks exist on a work item,
      // enforce the shared team locks uniformly across all teammates (private personal drafts do not block).
      if (teamLocks.length > 0) {
        return teamLocks;
      }
      const callerSlots = await this.listIssueSlots({ installScope, accountId, anchorId });
      return callerSlots
        .filter((s) => s && !isTeamSharedSlot(s.slot))
        .map((s) => ({
          slot: s.slot,
          storageKey: buildCheckpointKey({ installScope, accountId, anchorId, slot: s.slot }),
          scopeMode: 'personal',
          ownerHash: callerOwnerHash,
          capturedAt: s.capturedAt,
        }));
    },

    async listProjectItems({ installScope, accountId, projectKey }) {
      if (!isValidProjectKey(projectKey)) return [];
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const siteHash = computeOwnerHash(installScope, '__site__');
      const client = await getClient();

      const shardedSiteItems =
        typeof client.query === 'function'
          ? (
              await queryShardedPrefix(
                client,
                buildSiteProjectShardPrefix({ installScope, projectKey }),
                LIMITS.MAX_PROJECT_INDEX_ITEMS
              )
            ).filter((it) => it && it.siteHash === siteHash && it.scopeMode === 'team')
          : [];

      const siteProjKey = buildSiteProjectIndexKey({ installScope, projectKey });
      const siteProjRec = await client.get(siteProjKey);
      const legacySiteItems =
        siteProjRec && siteProjRec.siteHash === siteHash && Array.isArray(siteProjRec.items)
          ? siteProjRec.items.filter((it) => it && it.scopeMode === 'team')
          : [];

      const projKey = buildProjectIndexKey({ installScope, accountId, projectKey });
      const projRec = await client.get(projKey);
      const personalItems =
        projRec && projRec.ownerHash === expectedOwnerHash && Array.isArray(projRec.items)
          ? projRec.items.filter((it) => it && !isTeamSharedSlot(it.slot))
          : [];

      const dedup = new Map();
      for (const it of [...shardedSiteItems, ...legacySiteItems, ...personalItems]) {
        if (!it || !isValidIssueId(it.anchorId) || typeof it.slot !== 'string') continue;
        const k = it.storageKey || `${it.anchorId}:${it.slot}`;
        if (!dedup.has(k)) {
          dedup.set(k, it);
        }
      }
      return Array.from(dedup.values());
    },

    async listConfluenceImpactItems({ installScope, accountId, pageId }) {
      if (!isValidIssueId(String(pageId || ''))) return [];
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const siteHash = computeOwnerHash(installScope, '__site__');
      const client = await getClient();
      const cleanPageId = String(pageId).trim();

      const shardedSiteItems =
        typeof client.query === 'function'
          ? (
              await queryShardedPrefix(
                client,
                buildSiteConfluenceShardPrefix({ installScope, pageId: cleanPageId }),
                LIMITS.MAX_PROJECT_INDEX_ITEMS
              )
            ).filter((it) => it && it.siteHash === siteHash && it.scopeMode === 'team')
          : [];

      const scKey = buildSiteConfluenceIndexKey({ installScope, pageId: cleanPageId });
      const scRec = await client.get(scKey);
      const legacySiteItems =
        scRec && scRec.siteHash === siteHash && Array.isArray(scRec.items)
          ? scRec.items.filter((it) => it && it.scopeMode === 'team')
          : [];

      const cKey = buildConfluenceIndexKey({
        installScope,
        accountId,
        pageId: cleanPageId,
      });
      const cRec = await client.get(cKey);
      const personalItems =
        cRec && cRec.ownerHash === expectedOwnerHash && Array.isArray(cRec.items)
          ? cRec.items.filter((it) => it && !isTeamSharedSlot(it.slot))
          : [];

      const dedup = new Map();
      for (const it of [...shardedSiteItems, ...legacySiteItems, ...personalItems]) {
        if (!it || !isValidIssueId(it.anchorId) || typeof it.slot !== 'string') continue;
        const k = it.storageKey || `${it.anchorId}:${it.slot}`;
        if (!dedup.has(k)) {
          dedup.set(k, it);
        }
      }
      return Array.from(dedup.values());
    },

    async remove({
      installScope,
      accountId,
      anchorId,
      slot = 'default',
      projectKey = null,
      pageId = null,
    }) {
      const cleanSlot = normalizeSlotName(slot);
      const teamShared = isTeamSharedSlot(cleanSlot);
      const key = buildCheckpointKey({ installScope, accountId, anchorId, slot: cleanSlot });
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const siteHash = computeOwnerHash(installScope, '__site__');
      const client = await getClient();
      const supportsShardedQuery = typeof client.query === 'function';
      const existingRec = await client.get(key);

      // Delete secondary Confluence, Issue, and Project index shards BEFORE deleting the primary
      // snapshot record so an interrupted delete never orphans secondary shards without existingRec!
      const confPageIdsToClean = new Set();
      if (
        existingRec &&
        (teamShared || existingRec.ownerHash === expectedOwnerHash) &&
        Array.isArray(existingRec.snapshot?.confluencePages)
      ) {
        for (const pg of existingRec.snapshot.confluencePages) {
          const pid = String(pg?.id || '');
          if (isValidIssueId(pid)) confPageIdsToClean.add(pid);
        }
      }
      if (pageId && isValidIssueId(String(pageId))) {
        confPageIdsToClean.add(String(pageId).trim());
      }

      for (const pid of confPageIdsToClean) {
        if (!teamShared) {
          const cKey = buildConfluenceIndexKey({ installScope, accountId, pageId: pid });
          await withKeyMutex(cKey, async () => {
            const cRec = await client.get(cKey);
            if (cRec && cRec.ownerHash === expectedOwnerHash && Array.isArray(cRec.items)) {
              const kept = cRec.items.filter(
                (it) =>
                  !isTeamSharedSlot(it.slot) &&
                  !(it.anchorId === anchorId && it.slot === cleanSlot)
              );
              if (kept.length === 0) await client.delete(cKey);
              else await client.set(cKey, { ownerHash: expectedOwnerHash, items: kept });
            }
          });
        } else {
          if (supportsShardedQuery) {
            await client.delete(
              buildSiteConfluenceShardKey({
                installScope,
                pageId: pid,
                anchorId,
                slot: cleanSlot,
              })
            );
          }
          const scKey = buildSiteConfluenceIndexKey({ installScope, pageId: pid });
          await withKeyMutex(scKey, async () => {
            const scRec = await client.get(scKey);
            if (scRec && scRec.siteHash === siteHash && Array.isArray(scRec.items)) {
              const keptSite = scRec.items.filter((it) => it.storageKey !== key);
              if (keptSite.length === 0) await client.delete(scKey);
              else await client.set(scKey, { siteHash, items: keptSite });
            }
          });
        }
      }

      if (!teamShared) {
        const slotIdxKey = buildSlotIndexKey({ installScope, accountId, anchorId });
        await withKeyMutex(slotIdxKey, async () => {
          const dir = await client.get(slotIdxKey);
          if (dir && dir.ownerHash === expectedOwnerHash && Array.isArray(dir.slots)) {
            const remaining = dir.slots.filter(
              (s) => !isTeamSharedSlot(s.slot) && s.slot !== cleanSlot
            );
            if (remaining.length === 0) {
              await client.delete(slotIdxKey);
            } else {
              await client.set(slotIdxKey, { ownerHash: expectedOwnerHash, slots: remaining });
            }
          }
        });
      } else {
        if (supportsShardedQuery) {
          await client.delete(
            buildSiteIssueShardKey({ installScope, anchorId, slot: cleanSlot })
          );
        }
        const siteIssueKey = buildSiteIssueIndexKey({ installScope, anchorId });
        await withKeyMutex(siteIssueKey, async () => {
          const siteDir = await client.get(siteIssueKey);
          if (siteDir && siteDir.siteHash === siteHash && Array.isArray(siteDir.locks)) {
            const keptLocks = siteDir.locks.filter((l) => l.storageKey !== key);
            if (keptLocks.length === 0) {
              await client.delete(siteIssueKey);
            } else {
              await client.set(siteIssueKey, { siteHash, locks: keptLocks });
            }
          }
        });
      }

      // Clean up project radar index shards deterministically using BOTH caller-passed projectKey
      // AND stored opaque SHA-256 projectRefKeys (succeeds even when Jira returns 404/403 or issue moved projects!)
      const candidateProjRefKeys = new Set(
        Array.isArray(existingRec?.projectRefKeys)
          ? existingRec.projectRefKeys.filter((rk) => typeof rk === 'string')
          : []
      );
      if (projectKey && isValidProjectKey(projectKey)) {
        if (!teamShared) {
          candidateProjRefKeys.add(
            buildProjectIndexKey({ installScope, accountId, projectKey })
          );
        } else {
          candidateProjRefKeys.add(
            buildSiteProjectShardKey({ installScope, projectKey, anchorId, slot: cleanSlot })
          );
          candidateProjRefKeys.add(buildSiteProjectIndexKey({ installScope, projectKey }));
        }
      }

      for (const pRefKey of candidateProjRefKeys) {
        if (pRefKey.startsWith('cppi3:')) {
          if (supportsShardedQuery) {
            await client.delete(pRefKey);
          }
        } else if (pRefKey.startsWith('cppi:v3:')) {
          await withKeyMutex(pRefKey, async () => {
            const siteProjRec = await client.get(pRefKey);
            if (siteProjRec && siteProjRec.siteHash === siteHash && Array.isArray(siteProjRec.items)) {
              const keptProj = siteProjRec.items.filter((it) => it.storageKey !== key);
              if (keptProj.length === 0) await client.delete(pRefKey);
              else await client.set(pRefKey, { siteHash, items: keptProj });
            }
          });
        } else if (pRefKey.startsWith('cpp:v2:')) {
          await withKeyMutex(pRefKey, async () => {
            const projRec = await client.get(pRefKey);
            if (projRec && projRec.ownerHash === expectedOwnerHash && Array.isArray(projRec.items)) {
              const remainingItems = projRec.items.filter(
                (it) =>
                  !isTeamSharedSlot(it.slot) &&
                  !(it.anchorId === anchorId && it.slot === cleanSlot)
              );
              if (remainingItems.length === 0) await client.delete(pRefKey);
              else await client.set(pRefKey, { ownerHash: expectedOwnerHash, items: remainingItems });
            }
          });
        }
      }

      // Delete primary snapshot record LAST after all secondary shards are cleanly pruned
      await client.delete(key);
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
      return withKeyMutex(key, async () => {
        const prev = await client.get(key);
        const candidateAt =
          typeof eventAt === 'string' && Number.isFinite(Date.parse(eventAt))
            ? eventAt
            : new Date(now()).toISOString();

        // Monotonic guard: out-of-order older async events must never regress lastEventAt or versionNumber
        const prevMs = prev?.lastEventAt ? Date.parse(prev.lastEventAt) : NaN;
        const candMs = Date.parse(candidateAt);
        const safeAt =
          Number.isFinite(prevMs) && Number.isFinite(candMs) && prevMs > candMs
            ? prev.lastEventAt
            : candidateAt;

        const prevCount =
          prev && typeof prev.eventCount === 'number' && Number.isFinite(prev.eventCount)
            ? prev.eventCount
            : 0;
        const prevVer = Number.isInteger(prev?.versionNumber) ? prev.versionNumber : 0;
        const candVer = Number.isInteger(versionNumber) && versionNumber > 0 ? versionNumber : 0;
        const maxVer = Math.max(prevVer, candVer);
        const prevRecentAts = Array.isArray(prev?.recentEventAts)
          ? prev.recentEventAts.filter((ts) => typeof ts === 'string')
          : prev?.lastEventAt
          ? [prev.lastEventAt]
          : [];

        const nextPulse = {
          schema: 1,
          sourceKind: sourceKind === 'confluence' ? 'confluence' : 'jira',
          lastEventAt: safeAt,
          eventCount: prevCount + 1,
          recentEventAts: [candidateAt, ...prevRecentAts].slice(0, 32),
          ...(maxVer > 0 ? { versionNumber: maxVer } : {}),
        };
        await client.set(key, nextPulse);
        return nextPulse;
      });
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
        const kind =
          t.sourceKind === 'confluence' ? 'confluence' : t.sourceKind === 'jira' ? 'jira' : '';
        const sid = String(t.sourceId || '').trim();
        if (!kind || !isValidIssueId(sid)) continue;
        dedup.set(`${kind}:${sid}`, { sourceKind: kind, sourceId: sid });
      }
      const uniqueTargets = Array.from(dedup.values()).slice(0, 48);
      const targetByKey = new Map(
        uniqueTargets.map((target) => [
          buildEventPulseKey({
            installScope,
            sourceKind: target.sourceKind,
            sourceId: target.sourceId,
          }),
          target,
        ])
      );

      if (typeof client.batchGet === 'function') {
        const allKeys = Array.from(targetByKey.keys());
        const out = [];
        for (let i = 0; i < allKeys.length; i += 25) {
          const chunk = allKeys.slice(i, i + 25).map((key) => ({ key }));
          const batchRes = await client.batchGet(chunk);
          const hits = Array.isArray(batchRes?.successfulKeys) ? batchRes.successfulKeys : [];
          for (const hit of hits) {
            const target = targetByKey.get(hit?.key);
            const rec = hit?.value;
            if (!target || !rec || rec.schema !== 1 || typeof rec.lastEventAt !== 'string') {
              continue;
            }
            out.push({
              sourceKind: target.sourceKind,
              sourceId: target.sourceId,
              lastEventAt: rec.lastEventAt,
              eventCount: Number.isFinite(rec.eventCount) ? rec.eventCount : 1,
              ...(Array.isArray(rec.recentEventAts) ? { recentEventAts: rec.recentEventAts } : {}),
              ...(Number.isInteger(rec.versionNumber) ? { versionNumber: rec.versionNumber } : {}),
            });
          }
        }
        return out;
      }

      const pulses = await Promise.all(
        Array.from(targetByKey.entries()).map(async ([key, target]) => {
          const rec = await client.get(key);
          if (!rec || rec.schema !== 1 || typeof rec.lastEventAt !== 'string') {
            return null;
          }
          return {
            sourceKind: target.sourceKind,
            sourceId: target.sourceId,
            lastEventAt: rec.lastEventAt,
            eventCount: Number.isFinite(rec.eventCount) ? rec.eventCount : 1,
            ...(Array.isArray(rec.recentEventAts) ? { recentEventAts: rec.recentEventAts } : {}),
            ...(Number.isInteger(rec.versionNumber) ? { versionNumber: rec.versionNumber } : {}),
          };
        })
      );
      return pulses.filter(Boolean);
    },
  };
}
