// Forge KVS wrapper with cryptographic owner isolation and 30-day read-time TTL.
// Never trusts client-supplied accountId; hashes storage keys to stay within KVS key limits
// and keep user identifiers out of stored records.
import { createHash } from 'node:crypto';
import {
  isValidIssueId,
  isValidSnapshotShape,
  isSnapshotExpired,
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

export function computeOwnerHash(installScope, accountId) {
  return createHash('sha256')
    .update(`owner:v1|${installScope.trim()}|${accountId.trim()}`, 'utf8')
    .digest('hex');
}

export function buildCheckpointKey({ installScope, accountId, anchorId }) {
  validateTrustedPrincipal({ installScope, accountId, anchorId });
  const digest = createHash('sha256')
    .update(`cpkey:v1|${installScope.trim()}|${accountId.trim()}|${anchorId}`, 'utf8')
    .digest('hex');
  // 70 chars, matches /^[a-zA-Z0-9:._\s-#]+$/ and well under 100-char Forge KVS limit.
  return `cp:v1:${digest}`;
}

async function resolveDefaultKvs() {
  const mod = await import('@forge/kvs');
  return mod.kvs || mod.default;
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
    async get({ installScope, accountId, anchorId }) {
      const key = buildCheckpointKey({ installScope, accountId, anchorId });
      const expectedOwnerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const record = await client.get(key);

      if (record === undefined || record === null) {
        return { snapshot: null, expired: false, corrupted: false };
      }

      if (
        typeof record !== 'object' ||
        record.recordVersion !== 1 ||
        record.ownerHash !== expectedOwnerHash ||
        !isValidSnapshotShape(record.snapshot) ||
        record.snapshot.anchorId !== anchorId
      ) {
        return { snapshot: null, expired: false, corrupted: true };
      }

      const expired = isSnapshotExpired(record.snapshot, now(), ttlMs);
      return {
        snapshot: record.snapshot,
        expired,
        corrupted: false,
      };
    },

    async save({ installScope, accountId, anchorId }, snapshot) {
      const key = buildCheckpointKey({ installScope, accountId, anchorId });
      if (!isValidSnapshotShape(snapshot) || snapshot.anchorId !== anchorId) {
        throw new StoreSecurityError(
          REASON_CODES.INVALID_BASELINE,
          'Refusing to persist malformed or mismatched snapshot'
        );
      }
      const ownerHash = computeOwnerHash(installScope, accountId);
      const client = await getClient();
      const record = {
        recordVersion: 1,
        ownerHash,
        snapshot,
      };
      await client.set(key, record);
      return { savedAt: snapshot.capturedAt };
    },

    async remove({ installScope, accountId, anchorId }) {
      const key = buildCheckpointKey({ installScope, accountId, anchorId });
      const client = await getClient();
      await client.delete(key);
      return { deleted: true };
    },
  };
}
