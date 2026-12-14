// Application service orchestrating user-scoped Jira reads, owner-isolated KVS storage,
// and deterministic context verification.
import {
  capture,
  check,
  hashValue,
  isValidIssueId,
  STATES,
  REASON_CODES,
  RECOMMENDATIONS,
  FIELD_LABELS,
  LIMITS,
} from '../core/checkpoint.mjs';
import { createCheckpointStore, StoreSecurityError } from './checkpointStore.mjs';
import { createJiraAdapter } from './jiraAdapter.mjs';

const ISSUE_KEY_OR_ID_PATTERN = /^(?:[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}|[0-9]{1,32})$/i;

export function isValidIssueKeyOrId(value) {
  return typeof value === 'string' && ISSUE_KEY_OR_ID_PATTERN.test(value.trim());
}

function shortHash(hex) {
  return typeof hex === 'string' && hex.length >= 12 ? hex.slice(0, 12) : null;
}

function buildUnavailableReport({ checkedAt, reasonCode, anchorMeta = null, checkpointAt = null }) {
  const safeReason = reasonCode || REASON_CODES.INCOMPLETE_CONTEXT;
  const hideStoredMetadata =
    safeReason === REASON_CODES.ANCHOR_UNAVAILABLE ||
    safeReason === REASON_CODES.UNTRUSTED_CONTEXT;

  return {
    status: STATES.UNKNOWN,
    checkedAt,
    ...(checkpointAt && !hideStoredMetadata ? { checkpointAt } : {}),
    scope: anchorMeta && !hideStoredMetadata
      ? {
          anchorKey: anchorMeta.key || null,
          anchorId: anchorMeta.id || null,
          includedFields: ['summary', 'description', 'directBlockingDependencies'],
          maxDependencies: LIMITS.MAX_DEPENDENCIES,
          complete: false,
        }
      : null,
    changes: [],
    reasonCodes: [safeReason],
    recommendation: RECOMMENDATIONS[STATES.UNKNOWN],
    unavailableNotice: 'Some captured context is unavailable.',
    liveView: null,
  };
}

function enrichReport({ coreResult, checkedAt, snapshot, live, includeLivePreviews = true }) {
  const { liveView, contextInput } = live;
  const depKeyById = new Map(liveView.dependencies.map((d) => [d.id, d.key || d.id]));

  const currentHashes = {
    summaryHash: hashValue(contextInput.summary),
    descriptionHash: hashValue(contextInput.description),
    dependencySetHash: hashValue(
      [...contextInput.dependencies].map((d) => d.id).sort()
    ),
    dependencies: new Map(
      contextInput.dependencies.map((d) => [
        d.id,
        {
          summaryHash: hashValue(d.summary),
          descriptionHash: hashValue(d.description),
          statusHash: hashValue(d.statusId),
        },
      ])
    ),
  };

  const oldDepMap = new Map(
    snapshot && Array.isArray(snapshot.dependencies)
      ? snapshot.dependencies.map((d) => [d.id, d])
      : []
  );

  // Only enrich changes for currently readable items; never expose inaccessible IDs
  const readableChanges = coreResult.changes.map((chg) => {
    const fieldName = FIELD_LABELS[chg.field] || chg.field;
    if (chg.kind === 'anchor') {
      return {
        kind: 'anchor',
        field: fieldName,
        rawField: chg.field,
        sourceId: liveView.anchor.id,
        sourceKey: liveView.anchor.key,
        capturedFingerprint: snapshot ? shortHash(snapshot.anchor?.[chg.field]) : null,
        currentFingerprint: shortHash(currentHashes[chg.field]),
      };
    }
    const curDepHashes = currentHashes.dependencies.get(chg.sourceId);
    const oldDepHashes = oldDepMap.get(chg.sourceId);
    return {
      kind: 'dependency',
      field: fieldName,
      rawField: chg.field,
      sourceId: chg.sourceId,
      sourceKey: depKeyById.get(chg.sourceId) || null,
      capturedFingerprint: oldDepHashes ? shortHash(oldDepHashes[chg.field]) : null,
      currentFingerprint: curDepHashes ? shortHash(curDepHashes[chg.field]) : null,
    };
  });

  const hasUnavailableReason = coreResult.reasonCodes.includes(REASON_CODES.SOURCE_UNAVAILABLE);

  const report = {
    status: coreResult.status,
    checkedAt,
    ...(snapshot?.capturedAt ? { checkpointAt: snapshot.capturedAt } : {}),
    scope: {
      anchorId: liveView.anchor.id,
      anchorKey: liveView.anchor.key,
      includedFields: ['summary', 'description', 'directBlockingDependencies(summary,status,description)'],
      excludedByDesign: ['comments', 'attachments', 'assignee', 'labels', 'updatedTimestamp', 'nonBlockingLinks'],
      readableBlockingCount: liveView.dependencies.length,
      ignoredNonBlockingCount: liveView.anchor.ignoredNonBlockingCount,
      maxDependencies: LIMITS.MAX_DEPENDENCIES,
      complete: !hasUnavailableReason,
    },
    changes: readableChanges,
    reasonCodes: [...coreResult.reasonCodes],
    recommendation: RECOMMENDATIONS[coreResult.status] || RECOMMENDATIONS[STATES.UNKNOWN],
    ...(hasUnavailableReason ? { unavailableNotice: 'Some captured context is unavailable.' } : {}),
  };

  if (includeLivePreviews) {
    const changedAnchorFields = new Set(
      readableChanges.filter((c) => c.kind === 'anchor').map((c) => c.field)
    );
    const changedDepFieldsById = new Map();
    for (const c of readableChanges) {
      if (c.kind === 'dependency' && c.sourceId) {
        if (!changedDepFieldsById.has(c.sourceId)) changedDepFieldsById.set(c.sourceId, []);
        changedDepFieldsById.get(c.sourceId).push(c.field);
      }
    }

    report.liveView = {
      anchor: {
        id: liveView.anchor.id,
        key: liveView.anchor.key,
        summary: liveView.anchor.summary,
        statusName: liveView.anchor.statusName,
        descriptionPreview: liveView.anchor.descriptionPreview,
        summaryChanged: changedAnchorFields.has('summary'),
        descriptionChanged: changedAnchorFields.has('description'),
        dependencySetChanged: changedAnchorFields.has('dependencySet'),
        capturedSummaryFingerprint: snapshot ? shortHash(snapshot.anchor.summaryHash) : null,
        currentSummaryFingerprint: shortHash(currentHashes.summaryHash),
        capturedDescriptionFingerprint: snapshot ? shortHash(snapshot.anchor.descriptionHash) : null,
        currentDescriptionFingerprint: shortHash(currentHashes.descriptionHash),
      },
      dependencies: liveView.dependencies.map((d) => ({
        id: d.id,
        key: d.key,
        direction: d.direction,
        summary: d.summary,
        statusName: d.statusName,
        descriptionPreview: d.descriptionPreview,
        isNewSinceCheckpoint: snapshot ? !oldDepMap.has(d.id) : false,
        changedFields: changedDepFieldsById.get(d.id) || [],
      })),
    };
  }

  return report;
}

export function createCheckpointService({
  store = createCheckpointStore(),
  jiraAdapter = createJiraAdapter(),
  now = () => new Date(),
  ttlMs = LIMITS.DEFAULT_TTL_MS,
} = {}) {
  function nowIso() {
    return now().toISOString();
  }

  function nowMs() {
    return now().getTime();
  }

  function ensurePrincipal(principal) {
    if (
      !principal ||
      typeof principal !== 'object' ||
      typeof principal.accountId !== 'string' ||
      principal.accountId.trim().length < 3 ||
      typeof principal.installScope !== 'string' ||
      principal.installScope.trim().length < 2
    ) {
      throw new StoreSecurityError(
        REASON_CODES.UNTRUSTED_CONTEXT,
        'Trusted caller identity is required'
      );
    }
    return {
      accountId: principal.accountId.trim(),
      installScope: principal.installScope.trim(),
    };
  }

  return {
    /**
     * Read-only verification shared by both the Jira issue panel UI and the Rovo MCP tool.
     */
    async checkContext({
      principal,
      issueIdOrKey,
      trustedAnchorId = null,
      includeLivePreviews = true,
    }) {
      const checkedAt = nowIso();
      let cleanPrincipal;
      try {
        cleanPrincipal = ensurePrincipal(principal);
      } catch {
        return buildUnavailableReport({
          checkedAt,
          reasonCode: REASON_CODES.UNTRUSTED_CONTEXT,
        });
      }

      const targetRef = trustedAnchorId || issueIdOrKey;
      if (!isValidIssueKeyOrId(String(targetRef || ''))) {
        return buildUnavailableReport({
          checkedAt,
          reasonCode: REASON_CODES.INCOMPLETE_CONTEXT,
        });
      }

      // When numeric trustedAnchorId is already known from issuePanel extension context,
      // pre-read owner's baseline so missing dependency probes run in a single loadLiveContext pass.
      // Stored data is NEVER returned unless live anchor read succeeds under asUser().
      let preloadedRecord = null;
      if (trustedAnchorId && isValidIssueId(String(trustedAnchorId))) {
        preloadedRecord = await store.get({
          ...cleanPrincipal,
          anchorId: String(trustedAnchorId),
        });
      }

      const previousDepIds =
        preloadedRecord?.snapshot?.dependencies?.map((d) => d.id) || [];

      const firstLive = await jiraAdapter.loadLiveContext(String(targetRef).trim(), {
        previousDependencyIds: previousDepIds,
      });

      if (!firstLive.ok) {
        // Special handling when NO checkpoint exists yet and anchor itself is readable,
        // vs when anchor is unreadable or checkpoint exists.
        if (
          firstLive.reasonCode === REASON_CODES.DEPENDENCY_LIMIT_EXCEEDED &&
          firstLive.anchorMeta?.id
        ) {
          const rec =
            preloadedRecord ||
            (await store.get({ ...cleanPrincipal, anchorId: firstLive.anchorMeta.id }));
          if (!rec.snapshot && !rec.corrupted) {
            return {
              status: STATES.NONE,
              checkedAt,
              scope: {
                anchorId: firstLive.anchorMeta.id,
                anchorKey: firstLive.anchorMeta.key,
                maxDependencies: LIMITS.MAX_DEPENDENCIES,
                complete: false,
              },
              changes: [],
              reasonCodes: [REASON_CODES.DEPENDENCY_LIMIT_EXCEEDED],
              recommendation:
                `No checkpoint captured. This issue currently has more than ${LIMITS.MAX_DEPENDENCIES} direct blocking links, so a complete checkpoint cannot be captured until blocking links are within limit.`,
              liveView: null,
            };
          }
          return buildUnavailableReport({
            checkedAt,
            reasonCode: REASON_CODES.DEPENDENCY_LIMIT_EXCEEDED,
            anchorMeta: firstLive.anchorMeta,
            checkpointAt: rec.snapshot?.capturedAt || null,
          });
        }

        return buildUnavailableReport({
          checkedAt,
          reasonCode: firstLive.reasonCode,
          anchorMeta: firstLive.anchorMeta,
          checkpointAt: preloadedRecord?.snapshot?.capturedAt || null,
        });
      }

      const resolvedAnchorId = firstLive.contextInput.id;
      if (trustedAnchorId && String(trustedAnchorId) !== resolvedAnchorId) {
        return buildUnavailableReport({
          checkedAt,
          reasonCode: REASON_CODES.UNTRUSTED_CONTEXT,
        });
      }

      const storedRecord =
        preloadedRecord ||
        (await store.get({
          ...cleanPrincipal,
          anchorId: resolvedAnchorId,
        }));

      if (storedRecord.corrupted) {
        return buildUnavailableReport({
          checkedAt,
          reasonCode: REASON_CODES.INVALID_BASELINE,
          anchorMeta: firstLive.liveView.anchor,
        });
      }

      // If caller entered via issueKey (e.g. MCP tool) and baseline had old dependencies
      // that weren't probed in firstLive, run a second pass with previousDependencyIds.
      let finalLive = firstLive;
      if (!preloadedRecord && storedRecord.snapshot) {
        const currentIds = new Set(firstLive.contextInput.dependencies.map((d) => d.id));
        const unprobedOldIds = storedRecord.snapshot.dependencies
          .map((d) => d.id)
          .filter((id) => !currentIds.has(id));
        if (unprobedOldIds.length > 0) {
          finalLive = await jiraAdapter.loadLiveContext(resolvedAnchorId, {
            previousDependencyIds: unprobedOldIds,
          });
          if (!finalLive.ok) {
            return buildUnavailableReport({
              checkedAt,
              reasonCode: finalLive.reasonCode,
              anchorMeta: finalLive.anchorMeta || firstLive.liveView.anchor,
              checkpointAt: storedRecord.snapshot.capturedAt,
            });
          }
        }
      }

      const coreResult = check(storedRecord.snapshot, finalLive.contextInput, {
        verifiedRemovedIds: finalLive.verifiedRemovedIds,
        enforceExpiry: true,
        nowMs: nowMs(),
        ttlMs,
      });

      const report = enrichReport({
        coreResult,
        checkedAt,
        snapshot: storedRecord.snapshot,
        live: finalLive,
        includeLivePreviews,
      });

      if (! includeLivePreviews) {
        delete report.liveView;
      }
      return report;
    },

    /**
     * Captures or replaces the personal checkpoint for the trusted caller on the trusted anchor issue.
     * Never silently overwrites an existing or expired baseline unless confirmReplace === true.
     */
    async captureCheckpoint({ principal, trustedAnchorId, confirmReplace = false }) {
      const checkedAt = nowIso();
      let cleanPrincipal;
      try {
        cleanPrincipal = ensurePrincipal(principal);
      } catch {
        return {
          ok: false,
          errorCode: REASON_CODES.UNTRUSTED_CONTEXT,
          report: buildUnavailableReport({
            checkedAt,
            reasonCode: REASON_CODES.UNTRUSTED_CONTEXT,
          }),
        };
      }

      if (!isValidIssueId(String(trustedAnchorId || ''))) {
        return {
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          report: buildUnavailableReport({
            checkedAt,
            reasonCode: REASON_CODES.INCOMPLETE_CONTEXT,
          }),
        };
      }

      const anchorId = String(trustedAnchorId);
      const existing = await store.get({ ...cleanPrincipal, anchorId });
      if ((existing.snapshot || existing.corrupted) && confirmReplace !== true) {
        return {
          ok: false,
          errorCode: 'CONFIRM_REPLACE_REQUIRED',
          message:
            'A checkpoint already exists for this issue. Confirm replacement explicitly to overwrite your baseline.',
        };
      }

      const live = await jiraAdapter.loadLiveContext(anchorId);
      if (!live.ok) {
        return {
          ok: false,
          errorCode: live.reasonCode,
          report: buildUnavailableReport({
            checkedAt,
            reasonCode: live.reasonCode,
            anchorMeta: live.anchorMeta,
            checkpointAt: existing.snapshot?.capturedAt || null,
          }),
        };
      }

      const snapshot = capture(live.contextInput, checkedAt);
      await store.save({ ...cleanPrincipal, anchorId }, snapshot);

      const coreResult = check(snapshot, live.contextInput, {
        verifiedRemovedIds: [],
        enforceExpiry: true,
        nowMs: nowMs(),
        ttlMs,
      });

      return {
        ok: true,
        report: enrichReport({
          coreResult,
          checkedAt,
          snapshot,
          live,
          includeLivePreviews: true,
        }),
      };
    },

    /**
     * Deletes the caller's personal checkpoint on the trusted anchor issue.
     */
    async deleteCheckpoint({ principal, trustedAnchorId }) {
      const checkedAt = nowIso();
      let cleanPrincipal;
      try {
        cleanPrincipal = ensurePrincipal(principal);
      } catch {
        return {
          ok: false,
          errorCode: REASON_CODES.UNTRUSTED_CONTEXT,
          report: buildUnavailableReport({
            checkedAt,
            reasonCode: REASON_CODES.UNTRUSTED_CONTEXT,
          }),
        };
      }

      if (!isValidIssueId(String(trustedAnchorId || ''))) {
        return {
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          report: buildUnavailableReport({
            checkedAt,
            reasonCode: REASON_CODES.INCOMPLETE_CONTEXT,
          }),
        };
      }

      const anchorId = String(trustedAnchorId);
      await store.remove({ ...cleanPrincipal, anchorId });
      const report = await this.checkContext({
        principal: cleanPrincipal,
        trustedAnchorId: anchorId,
        includeLivePreviews: true,
      });
      return { ok: true, report };
    },
  };
}
