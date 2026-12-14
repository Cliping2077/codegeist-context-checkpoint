// Production pure deterministic context comparison engine.
// Zero Forge SDK, network, storage, or LLM calls.
import { createHash } from 'node:crypto';

export const STATES = Object.freeze({
  NONE: 'NO_CHECKPOINT',
  SAME: 'UNCHANGED',
  CHANGED: 'REVIEW_REQUIRED',
  UNKNOWN: 'CANNOT_VERIFY',
});

export const REASON_CODES = Object.freeze({
  INVALID_BASELINE: 'INVALID_BASELINE',
  EXPIRED_BASELINE: 'EXPIRED_BASELINE',
  SOURCE_UNAVAILABLE: 'SOURCE_UNAVAILABLE',
  INCOMPLETE_CONTEXT: 'INCOMPLETE_CONTEXT',
  DEPENDENCY_LIMIT_EXCEEDED: 'DEPENDENCY_LIMIT_EXCEEDED',
  FIELD_SIZE_EXCEEDED: 'FIELD_SIZE_EXCEEDED',
  ANCHOR_UNAVAILABLE: 'ANCHOR_UNAVAILABLE',
  CONCURRENT_MODIFICATION: 'CONCURRENT_MODIFICATION',
  TRANSIENT_API_ERROR: 'TRANSIENT_API_ERROR',
  UNTRUSTED_CONTEXT: 'UNTRUSTED_CONTEXT',
});

export const LIMITS = Object.freeze({
  MAX_DEPENDENCIES: 10,
  MAX_FIELD_BYTES: 262_144, // 256 KiB per field
  MAX_DEPTH: 64,
  MAX_ID_LENGTH: 32,
  DEFAULT_TTL_MS: 30 * 24 * 60 * 60 * 1000, // 30 days
});

export const RECOMMENDATIONS = Object.freeze({
  [STATES.NONE]:
    'No checkpoint exists for your account on this issue. Capture a checkpoint before handing the task to an agent.',
  [STATES.SAME]:
    'Selected readable fields and direct blocking dependencies match your captured fingerprint. Fingerprint equality does not guarantee code correctness or deployment safety.',
  [STATES.CHANGED]:
    'Selected Jira context changed since your checkpoint. Review the highlighted live fields and dependencies before continuing execution or merging.',
  [STATES.UNKNOWN]:
    'Some captured or current context could not be verified under your permissions. Do not assume context is unchanged; inspect the issue and linked items manually.',
});

class ValidationError extends Error {
  constructor(code, message) {
    super(message || code);
    this.name = 'ValidationError';
    this.code = code;
  }
}

function compareAscii(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

export function canonical(value, depth = 0) {
  if (depth > LIMITS.MAX_DEPTH) {
    throw new ValidationError(REASON_CODES.FIELD_SIZE_EXCEEDED, 'Maximum nesting depth exceeded');
  }
  if (value === null || typeof value === 'boolean') {
    return value;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) {
      throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Non-finite number in context');
    }
    return Object.is(value, -0) ? 0 : value;
  }
  if (typeof value === 'string') {
    return value.normalize('NFC').replace(/\r\n?/g, '\n');
  }
  if (Array.isArray(value)) {
    return value.map((item) => canonical(item, depth + 1));
  }
  if (
    value &&
    typeof value === 'object' &&
    [Object.prototype, null].includes(Object.getPrototypeOf(value))
  ) {
    const sortedKeys = Object.keys(value).sort(compareAscii);
    const out = {};
    for (const key of sortedKeys) {
      const normalizedKey = key.normalize('NFC').replace(/\r\n?/g, '\n');
      out[normalizedKey] = canonical(value[key], depth + 1);
    }
    return out;
  }
  throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Unsupported value type in context');
}

export function hashValue(value) {
  const serialized = JSON.stringify(canonical(value));
  if (Buffer.byteLength(serialized, 'utf8') > LIMITS.MAX_FIELD_BYTES) {
    throw new ValidationError(REASON_CODES.FIELD_SIZE_EXCEEDED, 'Field exceeds maximum byte limit');
  }
  return createHash('sha256').update(serialized, 'utf8').digest('hex');
}

export function isValidIssueId(id) {
  return (
    typeof id === 'string' &&
    id.length >= 1 &&
    id.length <= LIMITS.MAX_ID_LENGTH &&
    /^[0-9]+$/.test(id)
  );
}

export function isValidIsoTimestamp(ts) {
  if (typeof ts !== 'string' || ts.length > 64) return false;
  const parsed = Date.parse(ts);
  return Number.isFinite(parsed);
}

export function isSnapshotExpired(snapshot, nowMs = Date.now(), ttlMs = LIMITS.DEFAULT_TTL_MS) {
  if (!snapshot || !isValidIsoTimestamp(snapshot.capturedAt)) return true;
  const capturedMs = Date.parse(snapshot.capturedAt);
  const safeNow = Number.isFinite(nowMs) ? nowMs : Date.now();
  return safeNow - capturedMs > ttlMs;
}

function validateAndFingerprint(input) {
  if (!input || typeof input !== 'object' || input.complete !== true) {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Context marked incomplete');
  }
  if (!isValidIssueId(input.id)) {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid anchor issue ID');
  }
  if (typeof input.summary !== 'string') {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Missing anchor summary');
  }
  if (!Object.hasOwn(input, 'description')) {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Missing anchor description');
  }
  if (!Array.isArray(input.dependencies)) {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Missing dependencies list');
  }
  if (input.dependencies.length > LIMITS.MAX_DEPENDENCIES) {
    throw new ValidationError(
      REASON_CODES.DEPENDENCY_LIMIT_EXCEEDED,
      `Dependencies exceed limit of ${LIMITS.MAX_DEPENDENCIES}`
    );
  }

  const seenIds = new Set();
  const dependencies = input.dependencies
    .map((dep) => {
      if (!dep || typeof dep !== 'object') {
        throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid dependency entry');
      }
      if (!isValidIssueId(dep.id) || seenIds.has(dep.id) || dep.id === input.id) {
        throw new ValidationError(
          REASON_CODES.INCOMPLETE_CONTEXT,
          'Duplicate, self-referential, or invalid dependency ID'
        );
      }
      if (
        typeof dep.summary !== 'string' ||
        typeof dep.statusId !== 'string' ||
        dep.statusId.trim().length === 0 ||
        !Object.hasOwn(dep, 'description')
      ) {
        throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Incomplete dependency fields');
      }
      seenIds.add(dep.id);
      return {
        id: dep.id,
        summaryHash: hashValue(dep.summary),
        descriptionHash: hashValue(dep.description),
        statusHash: hashValue(dep.statusId),
      };
    })
    .sort((a, b) => compareAscii(a.id, b.id));

  return {
    schemaVersion: 1,
    anchorId: input.id,
    anchor: {
      summaryHash: hashValue(input.summary),
      descriptionHash: hashValue(input.description),
      dependencySetHash: hashValue(dependencies.map((d) => d.id)),
    },
    dependencies,
  };
}

export function isValidSnapshotShape(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  if (snapshot.schemaVersion !== 1) return false;
  if (!isValidIssueId(snapshot.anchorId)) return false;
  if (!isValidIsoTimestamp(snapshot.capturedAt)) return false;
  if (!snapshot.anchor || typeof snapshot.anchor !== 'object') return false;
  const hex64 = (s) => typeof s === 'string' && /^[a-f0-9]{64}$/.test(s);
  if (
    !hex64(snapshot.anchor.summaryHash) ||
    !hex64(snapshot.anchor.descriptionHash) ||
    !hex64(snapshot.anchor.dependencySetHash)
  ) {
    return false;
  }
  if (
    !Array.isArray(snapshot.dependencies) ||
    snapshot.dependencies.length > LIMITS.MAX_DEPENDENCIES
  ) {
    return false;
  }
  const seen = new Set();
  for (const dep of snapshot.dependencies) {
    if (!dep || typeof dep !== 'object') return false;
    if (!isValidIssueId(dep.id) || seen.has(dep.id)) return false;
    if (!hex64(dep.summaryHash) || !hex64(dep.descriptionHash) || !hex64(dep.statusHash)) {
      return false;
    }
    seen.add(dep.id);
  }
  return true;
}

export function capture(input, capturedAt = new Date().toISOString()) {
  const ts = typeof capturedAt === 'string' ? capturedAt : new Date().toISOString();
  if (!isValidIsoTimestamp(ts)) {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid capturedAt timestamp');
  }
  return {
    ...validateAndFingerprint(input),
    capturedAt: ts,
  };
}

function unknownResult(code, confirmedChanges = []) {
  return {
    status: STATES.UNKNOWN,
    changes: confirmedChanges,
    reasonCodes: [code],
  };
}

/**
 * Deterministically compares a stored Snapshot v1 against live normalized input.
 * Fail-closed rules:
 * - Never trusts unverified removals (cannot distinguish unlink from 403/404 permission loss).
 * - Never exposes inaccessible source IDs, counts, or hashes when SOURCE_UNAVAILABLE occurs.
 * - May still surface confirmed changes on currently readable fields alongside CANNOT_VERIFY.
 */
export function check(snapshot, input, options = {}) {
  const {
    verifiedRemovedIds = [],
    nowMs = null,
    ttlMs = LIMITS.DEFAULT_TTL_MS,
    enforceExpiry = false,
  } = options || {};

  let current;
  try {
    current = validateAndFingerprint(input);
  } catch (err) {
    const code = err instanceof ValidationError ? err.code : REASON_CODES.INCOMPLETE_CONTEXT;
    return unknownResult(code);
  }

  if (snapshot === null || snapshot === undefined) {
    return { status: STATES.NONE, changes: [], reasonCodes: [] };
  }

  if (!isValidSnapshotShape(snapshot) || snapshot.anchorId !== current.anchorId) {
    return unknownResult(REASON_CODES.INVALID_BASELINE);
  }

  if (enforceExpiry && isSnapshotExpired(snapshot, nowMs ?? Date.now(), ttlMs)) {
    return unknownResult(REASON_CODES.EXPIRED_BASELINE);
  }

  const verifiedRemovedSet = new Set(
    Array.isArray(verifiedRemovedIds) ? verifiedRemovedIds.filter(isValidIssueId) : []
  );

  const oldMap = new Map(snapshot.dependencies.map((d) => [d.id, d]));
  const nowMap = new Map(current.dependencies.map((d) => [d.id, d]));

  let hasUnverifiedMissingSource = false;
  for (const oldId of oldMap.keys()) {
    if (!nowMap.has(oldId) && !verifiedRemovedSet.has(oldId)) {
      hasUnverifiedMissingSource = true;
    }
  }

  const confirmedChanges = [];
  for (const field of ['summaryHash', 'descriptionHash']) {
    if (snapshot.anchor[field] !== current.anchor[field]) {
      confirmedChanges.push({ kind: 'anchor', field });
    }
  }
  // Only report dependencySetHash change when every missing old dependency was verified readable;
  // otherwise reporting dependencySetHash could leak the existence of a restricted dependency.
  if (!hasUnverifiedMissingSource && snapshot.anchor.dependencySetHash !== current.anchor.dependencySetHash) {
    confirmedChanges.push({ kind: 'anchor', field: 'dependencySetHash' });
  }

  for (const [id, curDep] of nowMap.entries()) {
    if (oldMap.has(id)) {
      const prevDep = oldMap.get(id);
      for (const field of ['summaryHash', 'descriptionHash', 'statusHash']) {
        if (prevDep[field] !== curDep[field]) {
          confirmedChanges.push({ kind: 'dependency', sourceId: id, field });
        }
      }
    }
  }

  if (hasUnverifiedMissingSource) {
    return unknownResult(REASON_CODES.SOURCE_UNAVAILABLE, confirmedChanges);
  }

  return {
    status: confirmedChanges.length > 0 ? STATES.CHANGED : STATES.SAME,
    changes: confirmedChanges,
    reasonCodes: [],
  };
}

export const FIELD_LABELS = Object.freeze({
  summaryHash: 'summary',
  descriptionHash: 'description',
  dependencySetHash: 'dependencySet',
  statusHash: 'status',
});
