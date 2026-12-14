// Production pure deterministic context comparison engine (v2.0 Cross-Product + Structural ADF + v1 backwards compatible).
// Zero Forge SDK, network, storage, or LLM calls.
import { createHash } from 'node:crypto';
import { analyzeDescriptionStructure, diffAdfProfiles } from './adfAnalyzer.mjs';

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
  CONFLUENCE_SOURCE_UNAVAILABLE: 'CONFLUENCE_SOURCE_UNAVAILABLE',
  INCOMPLETE_CONTEXT: 'INCOMPLETE_CONTEXT',
  DEPENDENCY_LIMIT_EXCEEDED: 'DEPENDENCY_LIMIT_EXCEEDED',
  CONFLUENCE_LIMIT_EXCEEDED: 'CONFLUENCE_LIMIT_EXCEEDED',
  FIELD_SIZE_EXCEEDED: 'FIELD_SIZE_EXCEEDED',
  ANCHOR_UNAVAILABLE: 'ANCHOR_UNAVAILABLE',
  CONCURRENT_MODIFICATION: 'CONCURRENT_MODIFICATION',
  TRANSIENT_API_ERROR: 'TRANSIENT_API_ERROR',
  UNTRUSTED_CONTEXT: 'UNTRUSTED_CONTEXT',
});

export const LIMITS = Object.freeze({
  MAX_DEPENDENCIES: 10,
  MAX_CONFLUENCE_PAGES: 10,
  MAX_SLOTS_PER_ISSUE: 5,
  MAX_PROJECT_INDEX_ITEMS: 50,
  MAX_AUDIT_EVENTS: 15,
  MAX_FIELD_BYTES: 262_144, // 256 KiB per field
  MAX_DEPTH: 64,
  MAX_ID_LENGTH: 32,
  DEFAULT_TTL_MS: 30 * 24 * 60 * 60 * 1000, // 30 days
});

export const RECOMMENDATIONS = Object.freeze({
  [STATES.NONE]:
    'No checkpoint exists in this slot for your account. Capture a checkpoint before handing the task to an agent.',
  [STATES.SAME]:
    'Selected readable Jira fields, structural ADF sections, direct blocking dependencies, and linked Confluence specs match your captured fingerprint. Fingerprint equality does not guarantee code correctness or deployment safety.',
  [STATES.CHANGED]:
    'Connected context drifted since your checkpoint. Review the highlighted Jira fields, ADF structural sections, reopened blockers, or updated Confluence spec versions before continuing or merging.',
  [STATES.UNKNOWN]:
    'Some captured or current context could not be verified under your permissions. Do not assume context is unchanged; inspect the issue and linked specifications manually.',
});

export class ValidationError extends Error {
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

export function normalizeSlotName(slot) {
  if (slot === undefined || slot === null || slot === '') return 'default';
  if (typeof slot !== 'string') {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid slot name');
  }
  const cleaned = slot.trim().toLowerCase();
  if (!/^[a-z0-9][a-z0-9_-]{0,23}$/.test(cleaned)) {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Slot must match /^[a-z0-9][a-z0-9_-]{0,23}$/');
  }
  return cleaned;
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

  // Optional linked Confluence specification pages (v2 extension, defaults to [])
  const rawConfPages = input.confluencePages === undefined ? [] : input.confluencePages;
  if (!Array.isArray(rawConfPages)) {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid confluencePages list');
  }
  if (rawConfPages.length > LIMITS.MAX_CONFLUENCE_PAGES) {
    throw new ValidationError(
      REASON_CODES.CONFLUENCE_LIMIT_EXCEEDED,
      `Confluence pages exceed limit of ${LIMITS.MAX_CONFLUENCE_PAGES}`
    );
  }

  const seenConfIds = new Set();
  const confluencePages = rawConfPages
    .map((pg) => {
      if (!pg || typeof pg !== 'object') {
        throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid Confluence page entry');
      }
      if (!isValidIssueId(pg.id) || seenConfIds.has(pg.id)) {
        throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Duplicate or invalid Confluence page ID');
      }
      if (
        typeof pg.title !== 'string' ||
        typeof pg.versionNumber !== 'number' ||
        !Number.isInteger(pg.versionNumber) ||
        pg.versionNumber < 1 ||
        typeof pg.status !== 'string' ||
        pg.status.trim().length === 0
      ) {
        throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Incomplete Confluence page metadata');
      }
      seenConfIds.add(pg.id);
      return {
        id: pg.id,
        titleHash: hashValue(pg.title),
        versionNumber: pg.versionNumber,
        versionHash: hashValue(pg.versionNumber),
        statusHash: hashValue(pg.status.trim().toLowerCase()),
      };
    })
    .sort((a, b) => compareAscii(a.id, b.id));

  const adfAnalysis = analyzeDescriptionStructure(input.description);

  return {
    schemaVersion: 2,
    anchorId: input.id,
    anchor: {
      summaryHash: hashValue(input.summary),
      descriptionHash: hashValue(input.description),
      dependencySetHash: hashValue(dependencies.map((d) => d.id)),
      confluenceSetHash: hashValue(confluencePages.map((p) => p.id)),
      adfProfile: adfAnalysis.profile,
    },
    dependencies,
    confluencePages,
    _liveAdfAnalysis: adfAnalysis,
  };
}

export function isValidSnapshotShape(snapshot) {
  if (!snapshot || typeof snapshot !== 'object') return false;
  if (snapshot.schemaVersion !== 1 && snapshot.schemaVersion !== 2) return false;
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
    snapshot.schemaVersion === 2 &&
    snapshot.anchor.confluenceSetHash !== undefined &&
    !hex64(snapshot.anchor.confluenceSetHash)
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

  if (snapshot.confluencePages !== undefined) {
    if (
      !Array.isArray(snapshot.confluencePages) ||
      snapshot.confluencePages.length > LIMITS.MAX_CONFLUENCE_PAGES
    ) {
      return false;
    }
    const seenPages = new Set();
    for (const pg of snapshot.confluencePages) {
      if (!pg || typeof pg !== 'object') return false;
      if (!isValidIssueId(pg.id) || seenPages.has(pg.id)) return false;
      if (
        !hex64(pg.titleHash) ||
        !hex64(pg.versionHash) ||
        !hex64(pg.statusHash) ||
        !Number.isInteger(pg.versionNumber)
      ) {
        return false;
      }
      seenPages.add(pg.id);
    }
  }
  return true;
}

export function capture(input, capturedAt = new Date().toISOString()) {
  const ts = typeof capturedAt === 'string' ? capturedAt : new Date().toISOString();
  if (!isValidIsoTimestamp(ts)) {
    throw new ValidationError(REASON_CODES.INCOMPLETE_CONTEXT, 'Invalid capturedAt timestamp');
  }
  const fingerprinted = validateAndFingerprint(input);
  delete fingerprinted._liveAdfAnalysis;
  return {
    ...fingerprinted,
    capturedAt: ts,
  };
}

function unknownResult(codes, confirmedChanges = [], structuralDiff = null) {
  const list = Array.isArray(codes) ? codes : [codes];
  return {
    status: STATES.UNKNOWN,
    changes: confirmedChanges,
    reasonCodes: list,
    ...(structuralDiff ? { structuralDiff } : {}),
  };
}

/**
 * Deterministically compares a stored Snapshot (v1 or v2) against live normalized input.
 * Fail-closed rules:
 * - Unverified missing Jira dependency OR unverified missing Confluence page -> CANNOT_VERIFY.
 * - Never exposes inaccessible IDs, counts, titles, or hashes when SOURCE_UNAVAILABLE occurs.
 * - Surfaces confirmed structural ADF section/facet diffs on readable sources.
 */
export function check(snapshot, input, options = {}) {
  const {
    verifiedRemovedIds = [],
    verifiedRemovedConfluenceIds = [],
    nowMs = null,
    ttlMs = LIMITS.DEFAULT_TTL_MS,
    enforceExpiry = false,
    includeStructuralDiff = false,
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

  const verifiedRemovedJiraSet = new Set(
    Array.isArray(verifiedRemovedIds) ? verifiedRemovedIds.filter(isValidIssueId) : []
  );
  const verifiedRemovedConfSet = new Set(
    Array.isArray(verifiedRemovedConfluenceIds)
      ? verifiedRemovedConfluenceIds.filter(isValidIssueId)
      : []
  );

  const oldJiraMap = new Map(snapshot.dependencies.map((d) => [d.id, d]));
  const nowJiraMap = new Map(current.dependencies.map((d) => [d.id, d]));

  let hasUnverifiedMissingJira = false;
  for (const oldId of oldJiraMap.keys()) {
    if (!nowJiraMap.has(oldId) && !verifiedRemovedJiraSet.has(oldId)) {
      hasUnverifiedMissingJira = true;
    }
  }

  const oldConfList = Array.isArray(snapshot.confluencePages) ? snapshot.confluencePages : [];
  const oldConfMap = new Map(oldConfList.map((p) => [p.id, p]));
  const nowConfMap = new Map(current.confluencePages.map((p) => [p.id, p]));

  let hasUnverifiedMissingConf = false;
  for (const oldPageId of oldConfMap.keys()) {
    if (!nowConfMap.has(oldPageId) && !verifiedRemovedConfSet.has(oldPageId)) {
      hasUnverifiedMissingConf = true;
    }
  }

  const confirmedChanges = [];
  for (const field of ['summaryHash', 'descriptionHash']) {
    if (snapshot.anchor[field] !== current.anchor[field]) {
      confirmedChanges.push({ kind: 'anchor', field });
    }
  }

  if (
    !hasUnverifiedMissingJira &&
    snapshot.anchor.dependencySetHash !== current.anchor.dependencySetHash
  ) {
    confirmedChanges.push({ kind: 'anchor', field: 'dependencySetHash' });
  }

  const baseConfSetHash = snapshot.anchor.confluenceSetHash || hashValue([]);
  if (
    !hasUnverifiedMissingConf &&
    (oldConfList.length > 0 || current.confluencePages.length > 0) &&
    baseConfSetHash !== current.anchor.confluenceSetHash
  ) {
    confirmedChanges.push({ kind: 'anchor', field: 'confluenceSetHash' });
  }

  for (const [id, curDep] of nowJiraMap.entries()) {
    if (oldJiraMap.has(id)) {
      const prevDep = oldJiraMap.get(id);
      for (const field of ['summaryHash', 'descriptionHash', 'statusHash']) {
        if (prevDep[field] !== curDep[field]) {
          confirmedChanges.push({ kind: 'dependency', sourceId: id, field });
        }
      }
    }
  }

  for (const [pageId, curPage] of nowConfMap.entries()) {
    if (oldConfMap.has(pageId)) {
      const prevPage = oldConfMap.get(pageId);
      if (prevPage.versionHash !== curPage.versionHash) {
        confirmedChanges.push({
          kind: 'confluence',
          sourceId: pageId,
          field: 'versionHash',
          capturedVersion: prevPage.versionNumber,
          currentVersion: curPage.versionNumber,
        });
      }
      if (prevPage.titleHash !== curPage.titleHash) {
        confirmedChanges.push({ kind: 'confluence', sourceId: pageId, field: 'titleHash' });
      }
      if (prevPage.statusHash !== curPage.statusHash) {
        confirmedChanges.push({ kind: 'confluence', sourceId: pageId, field: 'statusHash' });
      }
    }
  }

  let structuralDiff = null;
  if (
    includeStructuralDiff &&
    snapshot.anchor.descriptionHash !== current.anchor.descriptionHash &&
    snapshot.anchor.adfProfile
  ) {
    structuralDiff = diffAdfProfiles(snapshot.anchor.adfProfile, current._liveAdfAnalysis);
  }

  if (hasUnverifiedMissingJira || hasUnverifiedMissingConf) {
    const reasons = [];
    if (hasUnverifiedMissingJira) reasons.push(REASON_CODES.SOURCE_UNAVAILABLE);
    if (hasUnverifiedMissingConf) reasons.push(REASON_CODES.CONFLUENCE_SOURCE_UNAVAILABLE);
    return unknownResult(reasons, confirmedChanges, structuralDiff);
  }

  return {
    status: confirmedChanges.length > 0 ? STATES.CHANGED : STATES.SAME,
    changes: confirmedChanges,
    reasonCodes: [],
    ...(structuralDiff ? { structuralDiff } : {}),
  };
}

export const FIELD_LABELS = Object.freeze({
  summaryHash: 'summary',
  descriptionHash: 'description',
  dependencySetHash: 'dependencySet',
  confluenceSetHash: 'confluenceSet',
  statusHash: 'status',
  versionHash: 'version',
  titleHash: 'title',
});
