// Unified deterministic orchestration service v3.0 powering:
// 1. Jira Issue Panel Cockpit (`jira:issuePanel` — ADF sections, Parent/Subtasks, Blockers, Confluence AST sections, SVG Topology, Merkle v3 Receipts)
// 2. Jira Project Context Drift Radar (`jira:projectPage` — JQL auto-discovery, batch capture, parallel drift sweep)
// 3. 4-Tool Atlassian MCP Server (`rovo:mcp`)
// 4. Native Rovo Sentinel Agent (`rovo:agent`)
import {
  capture,
  check,
  isValidIssueId,
  normalizeSlotName,
  ValidationError,
  STATES,
  REASON_CODES,
  RECOMMENDATIONS,
  FIELD_LABELS,
  LIMITS,
} from '../core/checkpoint.mjs';
import {
  buildSnapshotMerkleData,
  buildAgentHandoffPrompt,
  buildPrVerificationReceipt,
  buildAgentRecoveryDeltaBrief,
} from '../core/receipt.mjs';
import {
  createCheckpointStore,
  isValidProjectKey,
  StoreSecurityError,
} from './checkpointStore.mjs';
import { createJiraAdapter } from './jiraAdapter.mjs';

const ISSUE_KEY_OR_ID_PATTERN = /^(?:[A-Z][A-Z0-9_]{0,19}-[1-9][0-9]{0,8}|[0-9]{1,32})$/i;

export function isValidIssueKeyOrId(value) {
  return typeof value === 'string' && ISSUE_KEY_OR_ID_PATTERN.test(value.trim());
}

function shortHash(hex) {
  return typeof hex === 'string' && hex.length >= 12 ? hex.slice(0, 12) : null;
}

function buildUnavailableReport({
  checkedAt,
  slot = 'default',
  reasonCode,
  anchorMeta = null,
  checkpointAt = null,
}) {
  const safeReason = reasonCode || REASON_CODES.INCOMPLETE_CONTEXT;
  const hideStoredMetadata =
    safeReason === REASON_CODES.ANCHOR_UNAVAILABLE ||
    safeReason === REASON_CODES.UNTRUSTED_CONTEXT;

  return {
    status: STATES.UNKNOWN,
    slot,
    checkedAt,
    ...(checkpointAt && !hideStoredMetadata ? { checkpointAt } : {}),
    scope:
      anchorMeta && !hideStoredMetadata
        ? {
            anchorKey: anchorMeta.key || null,
            anchorId: anchorMeta.id || null,
            projectKey: anchorMeta.projectKey || null,
            includedFields: [
              'summary',
              'description(structuralADF)',
              'parentWorkItem',
              'subtasks',
              'directBlockingDependencies',
              'linkedConfluencePages(structuralADF)',
            ],
            maxDependencies: LIMITS.MAX_DEPENDENCIES,
            maxSubtasks: LIMITS.MAX_SUBTASKS,
            maxConfluencePages: LIMITS.MAX_CONFLUENCE_PAGES,
            complete: false,
          }
        : null,
    changes: [],
    structuralDiff: null,
    confluenceDiffs: null,
    reasonCodes: [safeReason],
    recommendation: RECOMMENDATIONS[STATES.UNKNOWN],
    unavailableNotice: 'Some captured context is unavailable.',
    merkle: null,
    liveView: null,
  };
}

function enrichReport({
  coreResult,
  checkedAt,
  slot = 'default',
  snapshot,
  live,
  availableSlots = [],
  auditLog = [],
  includeLivePreviews = true,
}) {
  const { liveView, contextInput } = live;
  const depKeyById = new Map(liveView.dependencies.map((d) => [d.id, d.key || d.id]));
  const subKeyById = new Map((liveView.subtasks || []).map((s) => [s.id, s.key || s.id]));
  const confById = new Map((liveView.confluencePages || []).map((p) => [p.id, p]));

  const currentSnapshotLike = capture(contextInput, checkedAt);
  const currentMerkle = buildSnapshotMerkleData(currentSnapshotLike);
  const baselineMerkle = snapshot ? buildSnapshotMerkleData(snapshot) : null;

  const oldDepMap = new Map(
    snapshot && Array.isArray(snapshot.dependencies)
      ? snapshot.dependencies.map((d) => [d.id, d])
      : []
  );
  const oldSubMap = new Map(
    snapshot && Array.isArray(snapshot.subtasks)
      ? snapshot.subtasks.map((s) => [s.id, s])
      : []
  );
  const oldConfMap = new Map(
    snapshot && Array.isArray(snapshot.confluencePages)
      ? snapshot.confluencePages.map((p) => [p.id, p])
      : []
  );

  const curDepMap = new Map(currentSnapshotLike.dependencies.map((d) => [d.id, d]));
  const curSubMap = new Map((currentSnapshotLike.subtasks || []).map((s) => [s.id, s]));
  const curConfMap = new Map(
    (currentSnapshotLike.confluencePages || []).map((p) => [p.id, p])
  );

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
        currentFingerprint: shortHash(currentSnapshotLike.anchor?.[chg.field]),
      };
    }
    if (chg.kind === 'parent') {
      return {
        kind: 'parent',
        field: fieldName,
        rawField: chg.field,
        sourceId: chg.sourceId,
        sourceKey: liveView.parent?.key ? `Parent ${liveView.parent.key}` : `Parent #${chg.sourceId}`,
        capturedFingerprint: snapshot?.parent ? shortHash(snapshot.parent[chg.field]) : null,
        currentFingerprint: currentSnapshotLike.parent
          ? shortHash(currentSnapshotLike.parent[chg.field])
          : null,
      };
    }
    if (chg.kind === 'subtask') {
      const oldSub = oldSubMap.get(chg.sourceId);
      const curSub = curSubMap.get(chg.sourceId);
      const subKey = subKeyById.get(chg.sourceId);
      return {
        kind: 'subtask',
        field: fieldName,
        rawField: chg.field,
        sourceId: chg.sourceId,
        sourceKey: subKey ? `Subtask ${subKey}` : `Subtask #${chg.sourceId}`,
        capturedFingerprint: oldSub ? shortHash(oldSub[chg.field]) : null,
        currentFingerprint: curSub ? shortHash(curSub[chg.field]) : null,
      };
    }
    if (chg.kind === 'confluence') {
      const livePage = confById.get(chg.sourceId);
      const oldPage = oldConfMap.get(chg.sourceId);
      const curPage = curConfMap.get(chg.sourceId);
      const pageAdfDiff = coreResult.confluenceDiffs?.[chg.sourceId] || null;
      const sectionHints = pageAdfDiff?.sectionDiffs
        ?.map((sd) =>
          sd.liveHeading ? `Section "${sd.liveHeading}"` : `${sd.removedCount} section(s) removed`
        )
        .slice(0, 3);
      const facetHints = pageAdfDiff?.facetChanges?.map((fc) => fc.facet) || [];
      const versionPart =
        chg.capturedVersion !== undefined && chg.currentVersion !== undefined
          ? `v${chg.capturedVersion} → v${chg.currentVersion}`
          : null;
      const combinedDetail = [
        versionPart,
        ...(sectionHints || []),
        ...(facetHints.length ? [`facets: ${facetHints.join(',')}`] : []),
      ]
        .filter(Boolean)
        .join(' · ');

      return {
        kind: 'confluence',
        field: fieldName,
        rawField: chg.field,
        sourceId: chg.sourceId,
        sourceKey: livePage ? `Confluence: ${livePage.title}` : `Confluence #${chg.sourceId}`,
        ...(combinedDetail ? { detail: combinedDetail } : {}),
        ...(chg.capturedVersion !== undefined ? { capturedVersion: chg.capturedVersion } : {}),
        ...(chg.currentVersion !== undefined ? { currentVersion: chg.currentVersion } : {}),
        capturedFingerprint: oldPage ? shortHash(oldPage[chg.field]) : null,
        currentFingerprint: curPage ? shortHash(curPage[chg.field]) : null,
      };
    }
    const curDepHashes = curDepMap.get(chg.sourceId);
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

  const hasUnavailableReason =
    coreResult.reasonCodes.includes(REASON_CODES.SOURCE_UNAVAILABLE) ||
    coreResult.reasonCodes.includes(REASON_CODES.CONFLUENCE_SOURCE_UNAVAILABLE);

  const report = {
    status: coreResult.status,
    slot,
    checkedAt,
    ...(snapshot?.capturedAt ? { checkpointAt: snapshot.capturedAt } : {}),
    scope: {
      anchorId: liveView.anchor.id,
      anchorKey: liveView.anchor.key,
      projectKey: liveView.anchor.projectKey,
      includedFields: [
        'summary',
        'description(structuralADF)',
        'parentWorkItem(summary,status)',
        'subtasks(summary,status)',
        'directBlockingDependencies(summary,status,description)',
        'linkedConfluencePages(title,status,version,structuralADF)',
      ],
      excludedByDesign: [
        'comments',
        'attachments',
        'assignee',
        'labels',
        'updatedTimestamp',
        'nonBlockingLinks',
      ],
      adfSectionCount: liveView.anchor.adfSections?.length ?? 0,
      hasReadableParent: Boolean(liveView.parent),
      readableSubtaskCount: liveView.subtasks?.length ?? 0,
      readableBlockingCount: liveView.dependencies.length,
      readableConfluenceCount: liveView.confluencePages?.length ?? 0,
      ignoredNonBlockingCount: liveView.anchor.ignoredNonBlockingCount,
      maxDependencies: LIMITS.MAX_DEPENDENCIES,
      maxSubtasks: LIMITS.MAX_SUBTASKS,
      maxConfluencePages: LIMITS.MAX_CONFLUENCE_PAGES,
      complete: !hasUnavailableReason,
    },
    changes: readableChanges,
    structuralDiff: coreResult.structuralDiff || null,
    confluenceDiffs: coreResult.confluenceDiffs || null,
    reasonCodes: [...coreResult.reasonCodes],
    recommendation: RECOMMENDATIONS[coreResult.status] || RECOMMENDATIONS[STATES.UNKNOWN],
    ...(hasUnavailableReason ? { unavailableNotice: 'Some captured context is unavailable.' } : {}),
    merkle: {
      receiptId: currentMerkle?.receiptId || null,
      baselineRoot: baselineMerkle?.merkleRoot || null,
      currentRoot: currentMerkle?.merkleRoot || null,
      leafCount: currentMerkle?.leafCount || 0,
    },
  };

  report.artifacts = {
    handoffPrompt: buildAgentHandoffPrompt({
      issueKey: liveView.anchor.key,
      slot,
      report,
      merkleRoot: baselineMerkle?.merkleRoot || currentMerkle?.merkleRoot,
      receiptId: baselineMerkle?.receiptId || currentMerkle?.receiptId,
    }),
    prReceipt: buildPrVerificationReceipt({
      issueKey: liveView.anchor.key,
      slot,
      report,
      baselineMerkle,
      currentMerkle,
    }),
    recoveryDeltaBrief: buildAgentRecoveryDeltaBrief({
      issueKey: liveView.anchor.key,
      slot,
      report,
      baselineMerkle,
      currentMerkle,
    }),
  };

  if (includeLivePreviews) {
    const changedAnchorFields = new Set(
      readableChanges.filter((c) => c.kind === 'anchor').map((c) => c.field)
    );
    const parentChangedFields = readableChanges
      .filter((c) => c.kind === 'parent')
      .map((c) => c.field);

    const changedSubFieldsById = new Map();
    for (const c of readableChanges) {
      if (c.kind === 'subtask' && c.sourceId) {
        if (!changedSubFieldsById.has(c.sourceId)) changedSubFieldsById.set(c.sourceId, []);
        changedSubFieldsById.get(c.sourceId).push(c.field);
      }
    }

    const changedDepFieldsById = new Map();
    for (const c of readableChanges) {
      if (c.kind === 'dependency' && c.sourceId) {
        if (!changedDepFieldsById.has(c.sourceId)) changedDepFieldsById.set(c.sourceId, []);
        changedDepFieldsById.get(c.sourceId).push(c.field);
      }
    }

    const changedConfFieldsById = new Map();
    for (const c of readableChanges) {
      if (c.kind === 'confluence' && c.sourceId) {
        if (!changedConfFieldsById.has(c.sourceId)) changedConfFieldsById.set(c.sourceId, []);
        changedConfFieldsById.get(c.sourceId).push(c.detail || `${c.field} changed`);
      }
    }

    report.availableSlots = availableSlots;
    report.auditLog = auditLog;
    report.liveView = {
      anchor: {
        id: liveView.anchor.id,
        key: liveView.anchor.key,
        projectKey: liveView.anchor.projectKey,
        summary: liveView.anchor.summary,
        statusName: liveView.anchor.statusName,
        descriptionPreview: liveView.anchor.descriptionPreview,
        adfSections: liveView.anchor.adfSections || [],
        adfFacets: liveView.anchor.adfFacets || null,
        summaryChanged: changedAnchorFields.has('summary'),
        descriptionChanged: changedAnchorFields.has('description'),
        dependencySetChanged: changedAnchorFields.has('dependencySet'),
        subtaskSetChanged: changedAnchorFields.has('subtaskSet'),
        parentLinkChanged: changedAnchorFields.has('parentLink'),
        confluenceSetChanged: changedAnchorFields.has('confluenceSet'),
        capturedSummaryFingerprint: snapshot ? shortHash(snapshot.anchor.summaryHash) : null,
        currentSummaryFingerprint: shortHash(currentSnapshotLike.anchor.summaryHash),
        capturedDescriptionFingerprint: snapshot
          ? shortHash(snapshot.anchor.descriptionHash)
          : null,
        currentDescriptionFingerprint: shortHash(currentSnapshotLike.anchor.descriptionHash),
      },
      parent: liveView.parent
        ? {
            ...liveView.parent,
            isNewSinceCheckpoint: Boolean(
              snapshot && (!snapshot.parent || snapshot.parent.id !== liveView.parent.id)
            ),
            changedFields: parentChangedFields,
          }
        : null,
      subtasks: (liveView.subtasks || []).map((st) => ({
        ...st,
        isNewSinceCheckpoint: snapshot ? !oldSubMap.has(st.id) : false,
        changedFields: changedSubFieldsById.get(st.id) || [],
      })),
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
      confluencePages: (liveView.confluencePages || []).map((p) => {
        const prev = oldConfMap.get(p.id);
        return {
          id: p.id,
          title: p.title,
          versionNumber: p.versionNumber,
          capturedVersionNumber: prev ? prev.versionNumber : null,
          status: p.status,
          webui: p.webui,
          adfSectionCount: p.adfSectionCount ?? 0,
          structuralDiff: coreResult.confluenceDiffs?.[p.id] || null,
          isNewSinceCheckpoint: snapshot ? !oldConfMap.has(p.id) : false,
          changedBadges: changedConfFieldsById.get(p.id) || [],
        };
      }),
    };
  }

  return report;
}

async function mapWithConcurrency(items, concurrency, worker) {
  if (!items.length) return [];
  const results = new Array(items.length);
  let nextIdx = 0;
  const lanes = Array.from({ length: Math.min(concurrency, items.length) }, async () => {
    while (nextIdx < items.length) {
      const idx = nextIdx++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(lanes);
  return results;
}

function collectBaselineJiraIds(snapshot) {
  if (!snapshot) return [];
  const ids = [...(snapshot.dependencies || []).map((d) => d.id)];
  if (snapshot.parent?.id) ids.push(snapshot.parent.id);
  for (const st of snapshot.subtasks || []) {
    if (st?.id) ids.push(st.id);
  }
  return ids;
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
    async checkContext({
      principal,
      issueIdOrKey,
      trustedAnchorId = null,
      slot = 'default',
      includeLivePreviews = true,
      actorSource = 'UI',
      recordAudit = false,
    }) {
      const checkedAt = nowIso();
      let cleanPrincipal;
      let cleanSlot;
      try {
        cleanPrincipal = ensurePrincipal(principal);
        cleanSlot = normalizeSlotName(slot);
      } catch (err) {
        const code =
          err instanceof ValidationError ? err.code : REASON_CODES.UNTRUSTED_CONTEXT;
        return buildUnavailableReport({
          checkedAt,
          slot: typeof slot === 'string' ? slot : 'default',
          reasonCode: code,
        });
      }

      const targetRef = trustedAnchorId || issueIdOrKey;
      if (!isValidIssueKeyOrId(String(targetRef || ''))) {
        return buildUnavailableReport({
          checkedAt,
          slot: cleanSlot,
          reasonCode: REASON_CODES.INCOMPLETE_CONTEXT,
        });
      }

      let preloadedRecord = null;
      if (trustedAnchorId && isValidIssueId(String(trustedAnchorId))) {
        preloadedRecord = await store.get({
          ...cleanPrincipal,
          anchorId: String(trustedAnchorId),
          slot: cleanSlot,
        });
      }

      const previousDepIds = collectBaselineJiraIds(preloadedRecord?.snapshot);
      const previousConfIds =
        preloadedRecord?.snapshot?.confluencePages?.map((p) => p.id) || [];

      const firstLive = await jiraAdapter.loadLiveContext(String(targetRef).trim(), {
        previousDependencyIds: previousDepIds,
        previousConfluenceIds: previousConfIds,
      });

      if (!firstLive.ok) {
        if (
          firstLive.reasonCode === REASON_CODES.DEPENDENCY_LIMIT_EXCEEDED &&
          firstLive.anchorMeta?.id
        ) {
          const rec =
            preloadedRecord ||
            (await store.get({
              ...cleanPrincipal,
              anchorId: firstLive.anchorMeta.id,
              slot: cleanSlot,
            }));
          if (!rec.snapshot && !rec.corrupted) {
            return {
              status: STATES.NONE,
              slot: cleanSlot,
              checkedAt,
              scope: {
                anchorId: firstLive.anchorMeta.id,
                anchorKey: firstLive.anchorMeta.key,
                projectKey: firstLive.anchorMeta.projectKey,
                maxDependencies: LIMITS.MAX_DEPENDENCIES,
                complete: false,
              },
              changes: [],
              structuralDiff: null,
              reasonCodes: [REASON_CODES.DEPENDENCY_LIMIT_EXCEEDED],
              recommendation: `No checkpoint captured. This issue currently has more than ${LIMITS.MAX_DEPENDENCIES} direct blocking links, so a complete checkpoint cannot be captured until blocking links are within limit.`,
              liveView: null,
            };
          }
          return buildUnavailableReport({
            checkedAt,
            slot: cleanSlot,
            reasonCode: REASON_CODES.DEPENDENCY_LIMIT_EXCEEDED,
            anchorMeta: firstLive.anchorMeta,
            checkpointAt: rec.snapshot?.capturedAt || null,
          });
        }

        return buildUnavailableReport({
          checkedAt,
          slot: cleanSlot,
          reasonCode: firstLive.reasonCode,
          anchorMeta: firstLive.anchorMeta,
          checkpointAt: preloadedRecord?.snapshot?.capturedAt || null,
        });
      }

      const resolvedAnchorId = firstLive.contextInput.id;
      if (trustedAnchorId && String(trustedAnchorId) !== resolvedAnchorId) {
        return buildUnavailableReport({
          checkedAt,
          slot: cleanSlot,
          reasonCode: REASON_CODES.UNTRUSTED_CONTEXT,
        });
      }

      const storedRecord =
        preloadedRecord ||
        (await store.get({
          ...cleanPrincipal,
          anchorId: resolvedAnchorId,
          slot: cleanSlot,
        }));

      if (storedRecord.corrupted) {
        return buildUnavailableReport({
          checkedAt,
          slot: cleanSlot,
          reasonCode: REASON_CODES.INVALID_BASELINE,
          anchorMeta: firstLive.liveView.anchor,
        });
      }

      let finalLive = firstLive;
      if (!preloadedRecord && storedRecord.snapshot) {
        const currentJiraIds = new Set([
          ...firstLive.contextInput.dependencies.map((d) => d.id),
          ...(firstLive.contextInput.parent ? [firstLive.contextInput.parent.id] : []),
          ...(firstLive.contextInput.subtasks || []).map((s) => s.id),
        ]);
        const unprobedJira = collectBaselineJiraIds(storedRecord.snapshot).filter(
          (id) => !currentJiraIds.has(id)
        );

        const currentConfIds = new Set(
          (firstLive.contextInput.confluencePages || []).map((p) => p.id)
        );
        const unprobedConf = (storedRecord.snapshot.confluencePages || [])
          .map((p) => p.id)
          .filter((id) => !currentConfIds.has(id));

        if (unprobedJira.length > 0 || unprobedConf.length > 0) {
          finalLive = await jiraAdapter.loadLiveContext(resolvedAnchorId, {
            previousDependencyIds: unprobedJira,
            previousConfluenceIds: unprobedConf,
          });
          if (!finalLive.ok) {
            return buildUnavailableReport({
              checkedAt,
              slot: cleanSlot,
              reasonCode: finalLive.reasonCode,
              anchorMeta: finalLive.anchorMeta || firstLive.liveView.anchor,
              checkpointAt: storedRecord.snapshot.capturedAt,
            });
          }
        }
      }

      const coreResult = check(storedRecord.snapshot, finalLive.contextInput, {
        verifiedRemovedIds: finalLive.verifiedRemovedIds,
        verifiedRemovedConfluenceIds: finalLive.verifiedRemovedConfluenceIds || [],
        enforceExpiry: true,
        nowMs: nowMs(),
        ttlMs,
        includeStructuralDiff: true,
      });

      let auditLog = storedRecord.auditLog || [];
      if (recordAudit && storedRecord.snapshot) {
        const auditEntry = {
          at: checkedAt,
          source: actorSource,
          event: 'CHECK',
          status: coreResult.status,
          driftCount: coreResult.changes.length,
          reasonCodes: coreResult.reasonCodes,
        };
        await store.appendAuditEvent(
          { ...cleanPrincipal, anchorId: resolvedAnchorId, slot: cleanSlot },
          auditEntry
        );
        auditLog = [auditEntry, ...auditLog].slice(0, LIMITS.MAX_AUDIT_EVENTS);
      }

      const availableSlots = includeLivePreviews
        ? await store.listIssueSlots({ ...cleanPrincipal, anchorId: resolvedAnchorId })
        : [];

      const report = enrichReport({
        coreResult,
        checkedAt,
        slot: cleanSlot,
        snapshot: storedRecord.snapshot,
        live: finalLive,
        availableSlots,
        auditLog,
        includeLivePreviews,
      });

      if (storedRecord.snapshot && typeof store.getPlatformEventPulses === 'function') {
        const pulseTargets = [
          { sourceKind: 'jira', sourceId: resolvedAnchorId },
          ...collectBaselineJiraIds(storedRecord.snapshot).map((id) => ({
            sourceKind: 'jira',
            sourceId: id,
          })),
          ...finalLive.contextInput.dependencies.map((d) => ({
            sourceKind: 'jira',
            sourceId: d.id,
          })),
          ...(storedRecord.snapshot.confluencePages || []).map((p) => ({
            sourceKind: 'confluence',
            sourceId: p.id,
          })),
          ...(finalLive.contextInput.confluencePages || []).map((p) => ({
            sourceKind: 'confluence',
            sourceId: p.id,
          })),
        ];
        const rawPulses = await store.getPlatformEventPulses({
          installScope: cleanPrincipal.installScope,
          targets: pulseTargets,
        });
        const capturedMs = Date.parse(storedRecord.snapshot.capturedAt || '');
        const postBaseline = rawPulses.filter((p) => {
          const evMs = Date.parse(p.lastEventAt || '');
          return Number.isFinite(capturedMs) && Number.isFinite(evMs) && evMs > capturedMs;
        });
        const latestEventAt =
          postBaseline.length > 0
            ? postBaseline
                .map((p) => p.lastEventAt)
                .sort()
                .at(-1)
            : null;
        report.liveEventPulse = {
          active: true,
          postBaselineEventsCount: postBaseline.reduce((acc, p) => acc + (p.eventCount || 1), 0),
          touchedSourcesCount: postBaseline.length,
          latestEventAt,
          confluenceTriggered: postBaseline.some((p) => p.sourceKind === 'confluence'),
          jiraTriggered: postBaseline.some((p) => p.sourceKind === 'jira'),
        };
      }

      if (!includeLivePreviews) {
        delete report.liveView;
      }
      return report;
    },

    async captureCheckpoint({
      principal,
      trustedAnchorId = null,
      issueIdOrKey = null,
      slot = 'default',
      confirmReplace = false,
      actorSource = 'UI',
    }) {
      const checkedAt = nowIso();
      let cleanPrincipal;
      let cleanSlot;
      try {
        cleanPrincipal = ensurePrincipal(principal);
        cleanSlot = normalizeSlotName(slot);
      } catch (err) {
        const code =
          err instanceof ValidationError ? err.code : REASON_CODES.UNTRUSTED_CONTEXT;
        return {
          ok: false,
          errorCode: code,
          report: buildUnavailableReport({
            checkedAt,
            slot: typeof slot === 'string' ? slot : 'default',
            reasonCode: code,
          }),
        };
      }

      const targetRef = trustedAnchorId || issueIdOrKey;
      if (!isValidIssueKeyOrId(String(targetRef || ''))) {
        return {
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          report: buildUnavailableReport({
            checkedAt,
            slot: cleanSlot,
            reasonCode: REASON_CODES.INCOMPLETE_CONTEXT,
          }),
        };
      }

      if (trustedAnchorId && isValidIssueId(String(trustedAnchorId))) {
        const preExisting = await store.get({
          ...cleanPrincipal,
          anchorId: String(trustedAnchorId),
          slot: cleanSlot,
        });
        if ((preExisting.snapshot || preExisting.corrupted) && confirmReplace !== true) {
          return {
            ok: false,
            errorCode: 'CONFIRM_REPLACE_REQUIRED',
            slot: cleanSlot,
            message: `A checkpoint already exists in slot "${cleanSlot}". Set confirmReplace=true to explicitly overwrite your baseline.`,
          };
        }
      }

      const live = await jiraAdapter.loadLiveContext(String(targetRef).trim());
      if (!live.ok) {
        return {
          ok: false,
          errorCode: live.reasonCode,
          report: buildUnavailableReport({
            checkedAt,
            slot: cleanSlot,
            reasonCode: live.reasonCode,
            anchorMeta: live.anchorMeta,
          }),
        };
      }

      const anchorId = live.contextInput.id;
      if (trustedAnchorId && String(trustedAnchorId) !== anchorId) {
        return {
          ok: false,
          errorCode: REASON_CODES.UNTRUSTED_CONTEXT,
          report: buildUnavailableReport({
            checkedAt,
            slot: cleanSlot,
            reasonCode: REASON_CODES.UNTRUSTED_CONTEXT,
          }),
        };
      }

      const existing = await store.get({ ...cleanPrincipal, anchorId, slot: cleanSlot });
      if ((existing.snapshot || existing.corrupted) && confirmReplace !== true) {
        return {
          ok: false,
          errorCode: 'CONFIRM_REPLACE_REQUIRED',
          slot: cleanSlot,
          message: `A checkpoint already exists in slot "${cleanSlot}". Set confirmReplace=true to explicitly overwrite your baseline.`,
        };
      }

      const snapshot = capture(live.contextInput, checkedAt);
      const merkle = buildSnapshotMerkleData(snapshot);
      const auditEntry = {
        at: checkedAt,
        source: actorSource,
        event: existing.snapshot ? 'REPLACE' : 'CAPTURE',
        status: STATES.SAME,
        driftCount: 0,
        merkleShort: merkle?.merkleRoot?.slice(0, 12) || null,
      };

      try {
        await store.save(
          {
            ...cleanPrincipal,
            anchorId,
            slot: cleanSlot,
            projectKey: live.liveView.anchor.projectKey,
          },
          snapshot,
          {
            auditEntry,
            previousAuditLog: existing.auditLog || [],
          }
        );
      } catch (err) {
        const errCode =
          err instanceof StoreSecurityError ? err.code : REASON_CODES.INCOMPLETE_CONTEXT;
        return {
          ok: false,
          errorCode: errCode,
          message: err.message,
        };
      }

      const coreResult = check(snapshot, live.contextInput, {
        verifiedRemovedIds: [],
        verifiedRemovedConfluenceIds: [],
        enforceExpiry: true,
        nowMs: nowMs(),
        ttlMs,
        includeStructuralDiff: true,
      });

      const availableSlots = await store.listIssueSlots({ ...cleanPrincipal, anchorId });
      const updatedAuditLog = [auditEntry, ...(existing.auditLog || [])].slice(
        0,
        LIMITS.MAX_AUDIT_EVENTS
      );

      return {
        ok: true,
        slot: cleanSlot,
        report: enrichReport({
          coreResult,
          checkedAt,
          slot: cleanSlot,
          snapshot,
          live,
          availableSlots,
          auditLog: updatedAuditLog,
          includeLivePreviews: true,
        }),
      };
    },

    async deleteCheckpoint({
      principal,
      trustedAnchorId,
      slot = 'default',
      projectKey = null,
    }) {
      const checkedAt = nowIso();
      let cleanPrincipal;
      let cleanSlot;
      try {
        cleanPrincipal = ensurePrincipal(principal);
        cleanSlot = normalizeSlotName(slot);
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
            slot: cleanSlot,
            reasonCode: REASON_CODES.INCOMPLETE_CONTEXT,
          }),
        };
      }

      const anchorId = String(trustedAnchorId);
      let resolvedProjKey = projectKey;
      if (!resolvedProjKey) {
        const liveProbe = await jiraAdapter.loadLiveContext(anchorId);
        if (liveProbe.ok) {
          resolvedProjKey = liveProbe.liveView.anchor.projectKey;
        } else if (liveProbe.anchorMeta?.projectKey) {
          resolvedProjKey = liveProbe.anchorMeta.projectKey;
        }
      }

      await store.remove({
        ...cleanPrincipal,
        anchorId,
        slot: cleanSlot,
        projectKey: resolvedProjKey,
      });

      const report = await this.checkContext({
        principal: cleanPrincipal,
        trustedAnchorId: anchorId,
        slot: cleanSlot,
        includeLivePreviews: true,
      });
      return { ok: true, slot: cleanSlot, report };
    },

    async sweepProjectCheckpoints({
      principal,
      projectKey,
      actorSource = 'RADAR',
      includeDiscoveredUntracked = true,
    }) {
      const sweptAt = nowIso();
      let cleanPrincipal;
      try {
        cleanPrincipal = ensurePrincipal(principal);
      } catch {
        return {
          ok: false,
          errorCode: REASON_CODES.UNTRUSTED_CONTEXT,
          sweptAt,
          items: [],
          untrackedItems: [],
        };
      }

      if (!isValidProjectKey(projectKey)) {
        return {
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          sweptAt,
          items: [],
          untrackedItems: [],
        };
      }

      const cleanProjectKey = projectKey.trim().toUpperCase();
      const tracked = await store.listProjectItems({
        ...cleanPrincipal,
        projectKey: cleanProjectKey,
      });

      const verifiedItems = await mapWithConcurrency(tracked, 3, async (entry) => {
        const report = await this.checkContext({
          principal: cleanPrincipal,
          trustedAnchorId: entry.anchorId,
          issueIdOrKey: entry.anchorId,
          slot: entry.slot,
          includeLivePreviews: true,
          actorSource,
          recordAudit: false,
        });

        const accessible =
          !report.reasonCodes.includes(REASON_CODES.ANCHOR_UNAVAILABLE) &&
          !report.reasonCodes.includes(REASON_CODES.UNTRUSTED_CONTEXT);

        return {
          anchorId: accessible ? entry.anchorId : null,
          issueKey: accessible ? report.scope?.anchorKey || null : null,
          summary: accessible
            ? report.liveView?.anchor?.summary || '(Summary unavailable)'
            : '(Restricted or unavailable work item)',
          statusName: accessible ? report.liveView?.anchor?.statusName || null : null,
          slot: entry.slot,
          capturedAt: accessible ? report.checkpointAt || entry.capturedAt : null,
          checkedAt: report.checkedAt,
          status: report.status,
          driftCount: report.changes.length,
          changes: report.changes.map((c) => ({
            kind: c.kind,
            field: c.field,
            sourceKey: c.sourceKey,
            detail: c.detail || null,
          })),
          structuralSectionChanges:
            report.structuralDiff?.sectionDiffs?.map((s) => s.liveHeading || s.changeType) || [],
          blockingCount: report.scope?.readableBlockingCount ?? 0,
          subtaskCount: report.scope?.readableSubtaskCount ?? 0,
          confluenceCount: report.scope?.readableConfluenceCount ?? 0,
          reasonCodes: report.reasonCodes,
          receiptId: report.merkle?.receiptId || null,
        };
      });

      const activeItems = verifiedItems.filter((it) => it.status !== STATES.NONE);
      const trackedAnchorSet = new Set(activeItems.map((it) => it.anchorId).filter(Boolean));

      let untrackedItems = [];
      if (includeDiscoveredUntracked && typeof jiraAdapter.searchProjectActiveIssues === 'function') {
        const discovered = await jiraAdapter.searchProjectActiveIssues(cleanProjectKey, {
          maxResults: 15,
        });
        untrackedItems = discovered.filter((d) => !trackedAnchorSet.has(d.anchorId));
      }

      const summary = {
        projectKey: cleanProjectKey,
        sweptAt,
        totalTracked: activeItems.length,
        discoveredUntrackedCount: untrackedItems.length,
        unchangedCount: activeItems.filter((i) => i.status === STATES.SAME).length,
        reviewRequiredCount: activeItems.filter((i) => i.status === STATES.CHANGED).length,
        cannotVerifyCount: activeItems.filter((i) => i.status === STATES.UNKNOWN).length,
      };
      summary.freshnessRatePercent =
        summary.totalTracked === 0
          ? 100
          : Math.round((summary.unchangedCount / summary.totalTracked) * 100);

      const markdownLines = [
        `## Context Drift Radar — Project \`${cleanProjectKey}\` Readiness Sweep`,
        ``,
        `- **Swept At**: \`${sweptAt}\``,
        `- **Active Personal Checkpoints**: \`${summary.totalTracked}\` (\`${summary.unchangedCount}\` Unchanged · \`${summary.reviewRequiredCount}\` Review Required · \`${summary.cannotVerifyCount}\` Cannot Verify)`,
        `- **Context Freshness Score**: \`${summary.freshnessRatePercent}%\``,
        `- **Untracked Active Project Issues**: \`${summary.discoveredUntrackedCount}\``,
        ``,
      ];

      if (activeItems.length > 0) {
        markdownLines.push(
          `| Issue | Slot | Status | Blockers | Subtasks | Confluence Specs | Drift / Reason |`,
          `|---|---|---|---|---|---|---|`
        );
        for (const item of activeItems) {
          const keyLabel = item.issueKey || '(Restricted)';
          const note =
            item.changes.length > 0
              ? item.changes
                  .map(
                    (c) =>
                      `${c.sourceKey || keyLabel}:${c.field}${c.detail ? `(${c.detail})` : ''}`
                  )
                  .join(', ')
              : item.reasonCodes.length > 0
              ? item.reasonCodes.join(', ')
              : 'Verified match';
          markdownLines.push(
            `| \`${keyLabel}\` | \`${item.slot}\` | **${item.status}** | ${item.blockingCount} | ${item.subtaskCount} | ${item.confluenceCount} | ${note} |`
          );
        }
      } else {
        markdownLines.push(
          `_No active checkpoints captured in project \`${cleanProjectKey}\` yet._`
        );
      }

      return {
        ok: true,
        summary,
        items: activeItems,
        untrackedItems,
        markdownReport: markdownLines.join('\n'),
      };
    },

    async validateWorkflowTransition({
      principal,
      trustedAnchorId,
      issueKey = null,
    }) {
      let cleanPrincipal;
      try {
        cleanPrincipal = ensurePrincipal(principal);
      } catch {
        return {
          result: false,
          status: STATES.UNKNOWN,
          reasonCode: REASON_CODES.UNTRUSTED_CONTEXT,
          errorMessage:
            'Context Checkpoint Gate [CANNOT_VERIFY]: Unable to establish trusted caller or installation identity for this workflow transition.',
        };
      }

      const anchorId = String(trustedAnchorId || '').trim();
      if (!isValidIssueId(anchorId)) {
        return {
          result: false,
          status: STATES.UNKNOWN,
          reasonCode: REASON_CODES.INCOMPLETE_CONTEXT,
          errorMessage:
            'Context Checkpoint Gate [CANNOT_VERIFY]: Missing or invalid Jira work item identifier in transition event.',
        };
      }

      const issueLabel =
        typeof issueKey === 'string' && isValidIssueKeyOrId(issueKey.trim())
          ? issueKey.trim().toUpperCase()
          : `issue #${anchorId}`;

      const slots = await store.listIssueSlots({
        ...cleanPrincipal,
        anchorId,
      });

      if (!Array.isArray(slots) || slots.length === 0) {
        return {
          result: false,
          status: STATES.NONE,
          reasonCode: 'NO_CHECKPOINT',
          errorMessage: `Context Checkpoint Gate [NO_CHECKPOINT]: No personal context baseline captured for ${issueLabel}. Capture a checkpoint in the Context Checkpoint panel or via Rovo/MCP before transitioning.`,
        };
      }

      const verifiedSlots = [];
      for (const entry of slots.slice(0, LIMITS.MAX_SLOTS_PER_ISSUE)) {
        const slotName = normalizeSlotName(entry?.slot || 'default');
        const report = await this.checkContext({
          principal: cleanPrincipal,
          trustedAnchorId: anchorId,
          issueIdOrKey: anchorId,
          slot: slotName,
          includeLivePreviews: false,
          actorSource: 'WORKFLOW_GATE',
          recordAudit: true,
        });

        if (report.status === STATES.CHANGED) {
          const receiptTag = report.merkle?.receiptId || 'REVIEW_REQUIRED';
          const driftSummary =
            report.changes
              .map((c) => (c.sourceKey ? `${c.sourceKey}:${c.field}` : c.field))
              .slice(0, 4)
              .join(', ') || 'context mutated';
          return {
            result: false,
            status: STATES.CHANGED,
            slot: slotName,
            receiptId: report.merkle?.receiptId || null,
            errorMessage: `Context Checkpoint Gate [${receiptTag}]: Unacknowledged context drift (REVIEW_REQUIRED) in slot "${slotName}" on ${issueLabel} (${driftSummary}). Re-verify and explicitly replace your baseline before transitioning.`,
          };
        }

        if (report.status !== STATES.SAME) {
          const codes = (report.reasonCodes || []).join(', ') || REASON_CODES.INCOMPLETE_CONTEXT;
          return {
            result: false,
            status: report.status,
            slot: slotName,
            reasonCode: codes,
            errorMessage: `Context Checkpoint Gate [${report.status}]: Slot "${slotName}" on ${issueLabel} failed verification (${codes}). Confirm Jira/Confluence permissions and baseline freshness before transitioning.`,
          };
        }

        verifiedSlots.push({
          slot: slotName,
          receiptId: report.merkle?.receiptId || null,
        });
      }

      return {
        result: true,
        status: STATES.SAME,
        verifiedSlots,
      };
    },

    async inspectConfluenceImpact({
      principal,
      pageId,
      fastBylineOnly = false,
    }) {
      const checkedAt = nowIso();
      let cleanPrincipal;
      try {
        cleanPrincipal = ensurePrincipal(principal);
      } catch {
        return {
          ok: false,
          errorCode: REASON_CODES.UNTRUSTED_CONTEXT,
          checkedAt,
          pageId: null,
          summary: {
            activeLocksCount: 0,
            freshCount: 0,
            driftedCount: 0,
            cannotVerifyCount: 0,
            workflowGatesBlockedCount: 0,
          },
          bylineTitle: 'Context Checkpoint',
          bylineTooltip: 'Unable to verify caller identity.',
          items: [],
        };
      }

      const cleanPageId = String(pageId || '').trim();
      if (!isValidIssueId(cleanPageId)) {
        return {
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          checkedAt,
          pageId: null,
          summary: {
            activeLocksCount: 0,
            freshCount: 0,
            driftedCount: 0,
            cannotVerifyCount: 0,
            workflowGatesBlockedCount: 0,
          },
          bylineTitle: 'Context Checkpoint',
          bylineTooltip: 'No Confluence page context available.',
          items: [],
        };
      }

      const indexed = await store.listConfluenceImpactItems({
        ...cleanPrincipal,
        pageId: cleanPageId,
      });

      if (indexed.length === 0) {
        return {
          ok: true,
          checkedAt,
          pageId: cleanPageId,
          summary: {
            activeLocksCount: 0,
            freshCount: 0,
            driftedCount: 0,
            cannotVerifyCount: 0,
            workflowGatesBlockedCount: 0,
          },
          bylineTitle: 'Context Checkpoint · 0 Locks',
          bylineTooltip:
            'No active Jira coding-agent checkpoints are currently locked to this Confluence specification.',
          items: [],
        };
      }

      if (fastBylineOnly) {
        const count = indexed.length;
        return {
          ok: true,
          checkedAt,
          pageId: cleanPageId,
          summary: {
            activeLocksCount: count,
            freshCount: 0,
            driftedCount: 0,
            cannotVerifyCount: 0,
            workflowGatesBlockedCount: 0,
          },
          bylineTitle: `Context Checkpoint · ${count} Agent Lock${count > 1 ? 's' : ''}`,
          bylineTooltip: `${count} active Jira baseline(s) depend on this Confluence page. Click to inspect live spec drift and blocked transitions.`,
          items: [],
        };
      }

      const evaluated = await mapWithConcurrency(indexed, 3, async (entry) => {
        const report = await this.checkContext({
          principal: cleanPrincipal,
          trustedAnchorId: entry.anchorId,
          issueIdOrKey: entry.anchorId,
          slot: entry.slot,
          includeLivePreviews: true,
          actorSource: 'CONFLUENCE_BYLINE',
          recordAudit: false,
        });

        const accessible =
          !report.reasonCodes.includes(REASON_CODES.ANCHOR_UNAVAILABLE) &&
          !report.reasonCodes.includes(REASON_CODES.UNTRUSTED_CONTEXT);

        const matchedConfPage = accessible
          ? (report.liveView?.confluencePages || []).find((p) => String(p.id) === cleanPageId) ||
            null
          : null;
        const pageDiff = accessible ? report.confluenceDiffs?.[cleanPageId] || null : null;
        const driftedSections =
          pageDiff?.sectionDiffs
            ?.map((sd) =>
              sd.liveHeading ? sd.liveHeading : `${sd.removedCount} section(s) removed`
            )
            .slice(0, 4) || [];

        return {
          anchorId: accessible ? entry.anchorId : null,
          issueKey: accessible ? report.scope?.anchorKey || null : null,
          summary: accessible
            ? report.liveView?.anchor?.summary || '(Summary unavailable)'
            : '(Restricted Jira work item)',
          statusName: accessible ? report.liveView?.anchor?.statusName || null : null,
          slot: entry.slot,
          status: report.status,
          capturedAt: accessible ? report.checkpointAt || entry.capturedAt : null,
          capturedVersionNumber: entry.capturedVersionNumber ?? null,
          liveVersionNumber: matchedConfPage?.versionNumber ?? null,
          pageTitle: matchedConfPage?.title || null,
          driftedSections,
          otherDriftCount: accessible
            ? report.changes.filter((c) => !(c.kind === 'confluence' && c.sourceId === cleanPageId))
                .length
            : 0,
          workflowGateBlocked: report.status !== STATES.SAME,
          receiptId: accessible ? report.merkle?.receiptId || null : null,
          reasonCodes: report.reasonCodes,
        };
      });

      const activeItems = evaluated.filter((it) => it.status !== STATES.NONE);
      const freshCount = activeItems.filter((i) => i.status === STATES.SAME).length;
      const driftedCount = activeItems.filter((i) => i.status === STATES.CHANGED).length;
      const cannotVerifyCount = activeItems.filter((i) => i.status === STATES.UNKNOWN).length;
      const workflowGatesBlockedCount = activeItems.filter((i) => i.workflowGateBlocked).length;
      const count = activeItems.length;

      let bylineTitle = `Context Checkpoint · ${count} Agent Lock${count === 1 ? '' : 's'}`;
      let bylineTooltip = `${count} active Jira baseline(s) are verified against this Confluence page.`;
      if (count === 0) {
        bylineTitle = 'Context Checkpoint · 0 Locks';
        bylineTooltip = 'No active Jira baselines are currently locked to this Confluence page.';
      } else if (driftedCount > 0) {
        bylineTitle = `Context Checkpoint · ${count} Lock${count === 1 ? '' : 's'} (${driftedCount} Drift!)`;
        bylineTooltip = `${driftedCount} locked Jira coding-agent baseline(s) drifted from this Confluence spec — transitions are blocked until reviewed.`;
      } else if (cannotVerifyCount > 0) {
        bylineTitle = `Context Checkpoint · ${count} Lock${count === 1 ? '' : 's'} (Verify)`;
        bylineTooltip = `${cannotVerifyCount} linked baseline(s) failed closed under current permissions.`;
      }

      return {
        ok: true,
        checkedAt,
        pageId: cleanPageId,
        summary: {
          activeLocksCount: count,
          freshCount,
          driftedCount,
          cannotVerifyCount,
          workflowGatesBlockedCount,
        },
        bylineTitle,
        bylineTooltip,
        items: activeItems,
      };
    },
  };
}
