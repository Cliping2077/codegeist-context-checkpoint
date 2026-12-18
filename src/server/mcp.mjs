// 5-Tool Deterministic Self-Healing Atlassian MCP (`rovo:mcp`) & Native Rovo Sentinel Agent (`rovo:agent`) Handlers:
// 1. capture-context-checkpoint (CREATE): Locks a named baseline slot for an issue under caller permissions
// 2. check-context-checkpoint   (GET)   : Verifies Jira fields, structural ADF sections, blockers, and Confluence specs + 1-roundtrip Recovery Delta
// 3. list-project-checkpoints   (GET)   : Sweeps and re-verifies caller's tracked checkpoints in a Jira project
// 4. get-handoff-receipt        (GET)   : Generates tamper-evident Merkle SHA-256 PR verification receipt & handoff contract
// 5. verify-handoff-receipt     (GET)   : Dual cryptographic SHA-256 Merkle proof + live Jira/Confluence graph verification for PR reviewers & CI agents
//
// Security invariants:
// - Principal (`accountId`, `installScope`) extracted strictly from platform `context` (2nd arg), NEVER `payload`.
// - Zero raw confidential descriptions or snapshot bodies returned.
import { createCheckpointService, isValidIssueKeyOrId } from './service.mjs';
import {
  isValidProjectKey,
  canonicalizeInstallScope,
  isTeamSharedSlot,
} from './checkpointStore.mjs';
import { STATES, REASON_CODES, RECOMMENDATIONS } from '../core/checkpoint.mjs';
import { verifyReceiptMarkdown } from '../../cli/verify-receipt.mjs';

export function extractTrustedMcpPrincipal(payload, context) {
  void payload;
  const accountId =
    (typeof context?.principal?.accountId === 'string' && context.principal.accountId.trim()) ||
    (typeof context?.accountId === 'string' && context.accountId.trim()) ||
    '';

  const rawScope =
    (typeof context?.cloudId === 'string' && context.cloudId.trim()) ||
    (typeof context?.installContext === 'string' && context.installContext.trim()) ||
    '';
  const installScope = canonicalizeInstallScope(rawScope);
  const siteUrl =
    typeof context?.siteUrl === 'string' && context.siteUrl.trim()
      ? context.siteUrl.trim()
      : null;

  if (!accountId || !installScope) {
    return { ok: false };
  }
  return {
    ok: true,
    principal: { accountId, installScope, ...(siteUrl ? { siteUrl } : {}) },
  };
}

function isValidForwardBlockerLeafProgression(
  receiptLeaves = [],
  liveLeaves = [],
  resolvedBlockerIds = [], capturedLeaves = []
) {
  if (
    !Array.isArray(receiptLeaves) ||
    !Array.isArray(liveLeaves) ||
    receiptLeaves.length === 0 ||
    receiptLeaves.length !== liveLeaves.length ||
    !Array.isArray(resolvedBlockerIds) ||
    resolvedBlockerIds.length === 0
  ) {
    return false;
  }
  const resolvedSet = new Set(resolvedBlockerIds.map((id) => String(id)));
  for (let i = 0; i < liveLeaves.length; i++) {
    const recLeaf = receiptLeaves[i];
    const curLeaf = liveLeaves[i];
    if (recLeaf === curLeaf) continue;
    if (recLeaf !== capturedLeaves[i]) return false;
    if (typeof recLeaf !== 'string' || typeof curLeaf !== 'string') return false;
    const recParts = recLeaf.split(':');
    const curParts = curLeaf.split(':');
    if (
      recParts.length !== 5 ||
      curParts.length !== 5 ||
      recParts[0] !== 'jira-dep' ||
      curParts[0] !== 'jira-dep' ||
      recParts[1] !== curParts[1] ||
      !resolvedSet.has(recParts[1]) ||
      recParts[2] !== curParts[2] ||
      recParts[3] !== curParts[3] ||
      !/^[a-f0-9]{64}$/.test(recParts[4]) ||
      !/^[a-f0-9]{64}$/.test(curParts[4])
    ) {
      return false;
    }
  }
  return true;
}

function untrustedMcpResponse(readOnly = true) {
  return {
    deterministic: true,
    readOnly,
    status: STATES.UNKNOWN,
    checkedAt: new Date().toISOString(),
    changes: [],
    reasonCodes: [REASON_CODES.UNTRUSTED_CONTEXT],
    recommendation: RECOMMENDATIONS[STATES.UNKNOWN],
  };
}

function buildNextRecommendedAction(report, issueKey, slot) {
  if (report.status === STATES.SAME) {
    return {
      action: 'CHECK_TEAM_BEFORE_HANDOFF',
      tool: 'get-handoff-receipt',
      inputs: { issueKey, slot },
    };
  }
  if (report.status === STATES.CHANGED) {
    return {
      action: 'APPLY_RECOVERY_DELTA_AND_REALIGN',
      tool: null,
      reviewIn: 'Jira issue panel',
      requiresHumanApprovalBeforeReplace: true,
    };
  }
  if (report.status === STATES.NONE) {
    return {
      action: 'CAPTURE_INITIAL_CHECKPOINT',
      tool: 'capture-context-checkpoint',
      inputs: { issueKey, slot, confirmReplace: false },
    };
  }
  return {
    action: 'HALT_FAIL_CLOSED',
    tool: null,
    reason: 'Required Jira or Confluence context cannot be verified under caller permissions.',
  };
}

function formatCompactConfluenceDiffs(confluenceDiffs) {
  if (!confluenceDiffs || typeof confluenceDiffs !== 'object') return undefined;
  const entries = Object.entries(confluenceDiffs);
  if (entries.length === 0) return undefined;
  const out = {};
  for (const [pageId, diff] of entries) {
    const facets = Array.isArray(diff?.facetChanges)
      ? diff.facetChanges.map((f) => f.label).filter(Boolean)
      : [];
    const sections = Array.isArray(diff?.sectionDiffs)
      ? diff.sectionDiffs.map((s) => ({
          changeType: s.changeType,
          ...(s.liveHeading ? { section: s.liveHeading } : {}),
          ...(s.removedCount ? { removedCount: s.removedCount } : {}),
        }))
      : [];
    if (facets.length > 0 || sections.length > 0) {
      out[pageId] = { facets, sections };
    }
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function formatCompactMcpReport(report, fallbackIssueKey) {
  const cleanKey = report.scope?.anchorKey || fallbackIssueKey.toUpperCase();
  const cleanSlot = report.slot || 'default';
  const compactConfDiffs = formatCompactConfluenceDiffs(report.confluenceDiffs);

  return {
    deterministic: true,
    readOnly: true,
    issueKey: cleanKey,
    slot: cleanSlot,
    status: report.status,
    workflowGateVerdict: 'NOT_EVALUATED',
    checkedAt: report.checkedAt,
    ...(report.checkpointAt ? { checkpointAt: report.checkpointAt } : {}),
    ...(report.merkle?.receiptId ? { receiptId: report.merkle.receiptId } : {}),
    ...(report.merkle?.baselineRoot ? { baselineMerkleRoot: report.merkle.baselineRoot } : {}),
    ...(report.merkle?.currentRoot ? { merkleRoot: report.merkle.currentRoot } : {}),
    ...(report.scope
      ? {
          scope: {
            includedFields: report.scope.includedFields,
            adfSectionCount: report.scope.adfSectionCount ?? 0,
            readableBlockingCount: report.scope.readableBlockingCount ?? 0,
            readableConfluenceCount: report.scope.readableConfluenceCount ?? 0,
            complete: report.scope.complete,
          },
        }
      : {}),
    changes: report.changes.map((c) => ({
      kind: c.kind,
      field: c.field,
      ...(c.sourceKey ? { sourceKey: c.sourceKey } : {}),
      ...(c.detail ? { detail: c.detail } : {}),
    })),
    ...(report.structuralDiff &&
    (report.structuralDiff.facetChanges?.length > 0 ||
      report.structuralDiff.sectionDiffs?.length > 0)
      ? {
          structuralDiff: {
            facets: report.structuralDiff.facetChanges.map((f) => f.label),
            sections: report.structuralDiff.sectionDiffs.map((s) => ({
              changeType: s.changeType,
              ...(s.liveHeading ? { section: s.liveHeading } : {}),
              ...(s.removedCount ? { removedCount: s.removedCount } : {}),
            })),
          },
        }
      : {}),
    ...(compactConfDiffs ? { confluenceDiffs: compactConfDiffs } : {}),
    ...(report.status === STATES.CHANGED && report.liveEventPulse?.postBaselineEventsCount > 0
      ? { liveEventPulse: report.liveEventPulse }
      : {}),
    ...(report.status === STATES.CHANGED && report.artifacts?.recoveryDeltaBrief
      ? { recoveryDeltaBrief: report.artifacts.recoveryDeltaBrief }
      : {}),
    ...(report.status === STATES.CHANGED && report.driftedLiveContext
      ? { driftedLiveContext: report.driftedLiveContext }
      : {}),
    ...(report.scopeMode ? { scopeMode: report.scopeMode } : {}),
    nextRecommendedAction: buildNextRecommendedAction(report, cleanKey, cleanSlot),
    reasonCodes: report.reasonCodes,
    recommendation: report.recommendation,
  };
}

function isTeamSharedSlotSafe(slot) {
  try { return isTeamSharedSlot(slot); } catch { return true; }
}

export function createMcpSuite(service = createCheckpointService()) {
  return {
    async checkContextCheckpoint(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(true);

      const rawIssueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!isValidIssueKeyOrId(rawIssueKey)) {
        return {
          deterministic: true,
          readOnly: true,
          status: STATES.UNKNOWN,
          checkedAt: new Date().toISOString(),
          changes: [],
          reasonCodes: [REASON_CODES.INCOMPLETE_CONTEXT],
          recommendation:
            'Provide a valid Jira issue key (for example, PROJ-123) to verify a context checkpoint.',
        };
      }

      const hasExplicitSlot = typeof payload?.slot === 'string' && payload.slot.trim().length > 0;
      const slot = hasExplicitSlot ? payload.slot.trim() : 'coding-agent';
      let report = await service.checkContext({
        principal: trusted.principal,
        issueIdOrKey: rawIssueKey,
        slot,
        includeLivePreviews: false,
        actorSource: 'MCP',
        recordAudit: false,
      });
      if (!hasExplicitSlot && report.status === STATES.NONE) {
        const shouldCheckPersonal =
          !report.scope?.anchorId ||
          typeof service.hasSlotRecord !== 'function' ||
          (await service.hasSlotRecord({
            principal: trusted.principal,
            anchorId: report.scope.anchorId,
            slot: 'default',
          }));
        if (shouldCheckPersonal) {
          const personalFallback = await service.checkContext({
            principal: trusted.principal,
            issueIdOrKey: rawIssueKey,
            slot: 'default',
            includeLivePreviews: false,
            actorSource: 'MCP',
            recordAudit: false,
          });
          if (personalFallback.status !== STATES.NONE) {
            report = personalFallback;
          }
        }
      }

      return formatCompactMcpReport(report, rawIssueKey);
    },

    async captureContextCheckpoint(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(false);

      const rawIssueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!isValidIssueKeyOrId(rawIssueKey)) {
        return {
          deterministic: true,
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          recommendation:
            'Provide a valid Jira issue key (for example, PROJ-123) to capture a context checkpoint.',
        };
      }

      const slot =
        typeof payload?.slot === 'string' && payload.slot.trim().length > 0
          ? payload.slot.trim()
          : 'coding-agent';
      const confirmReplace = payload?.confirmReplace === true;
      if (confirmReplace && isTeamSharedSlotSafe(slot)) {
        return {ok:false,readOnly:true,errorCode:'PANEL_REVIEW_REQUIRED',
          message:'Review the live changes in the Jira issue panel to replace a team baseline.'};
      }
      const res = await service.captureCheckpoint({
        principal: trusted.principal,
        issueIdOrKey: rawIssueKey,
        slot,
        confirmReplace,
        actorSource: 'MCP',
      });

      if (!res.ok) {
        return {
          deterministic: true,
          ok: false,
          errorCode: res.errorCode,
          slot: res.slot || slot,
          message:
            res.message ||
            'Could not capture a complete context checkpoint under your current permissions.',
          ...(res.report ? { status: res.report.status, reasonCodes: res.report.reasonCodes } : {}),
        };
      }

      return {
        deterministic: true,
        ok: true,
        ...formatCompactMcpReport(res.report, rawIssueKey),
        readOnly: false,
      };
    },

    async listProjectCheckpoints(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(true);

      const rawProjectKey =
        typeof payload?.projectKey === 'string' ? payload.projectKey.trim() : '';
      if (!isValidProjectKey(rawProjectKey)) {
        return {
          deterministic: true,
          readOnly: true,
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          recommendation: 'Provide a valid Jira project key (for example, PROJ).',
        };
      }

      const sweep = await service.sweepProjectCheckpoints({
        principal: trusted.principal,
        projectKey: rawProjectKey,
        actorSource: 'MCP',
      });

      return {
        deterministic: true,
        readOnly: true,
        ok: sweep.ok,
        summary: sweep.summary,
        items: sweep.items.map((it) => ({
          issueKey: it.issueKey,
          slot: it.slot,
          status: it.status,
          capturedAt: it.capturedAt,
          checkedAt: it.checkedAt,
          driftCount: it.driftCount,
          blockingCount: it.blockingCount,
          confluenceCount: it.confluenceCount,
          changes: it.changes,
          reasonCodes: it.reasonCodes,
          receiptId: it.receiptId,
        })),
      };
    },

    async getHandoffReceipt(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(true);

      const rawIssueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!isValidIssueKeyOrId(rawIssueKey)) {
        return {
          deterministic: true,
          readOnly: true,
          ok: false,
          errorCode: REASON_CODES.INCOMPLETE_CONTEXT,
          recommendation: 'Provide a valid Jira issue key (for example, PROJ-123).',
        };
      }

      const hasExplicitSlot = typeof payload?.slot === 'string' && payload.slot.trim().length > 0;
      const slot = hasExplicitSlot ? payload.slot.trim() : 'coding-agent';
      let report = await service.checkContext({
        principal: trusted.principal,
        issueIdOrKey: rawIssueKey,
        slot,
        includeLivePreviews: false,
        actorSource: 'MCP',
        recordAudit: false,
      });
      if (!hasExplicitSlot && report.status === STATES.NONE) {
        const shouldCheckPersonal =
          !report.scope?.anchorId ||
          typeof service.hasSlotRecord !== 'function' ||
          (await service.hasSlotRecord({
            principal: trusted.principal,
            anchorId: report.scope.anchorId,
            slot: 'default',
          }));
        if (shouldCheckPersonal) {
          const personalFallback = await service.checkContext({
            principal: trusted.principal,
            issueIdOrKey: rawIssueKey,
            slot: 'default',
            includeLivePreviews: false,
            actorSource: 'MCP',
            recordAudit: false,
          });
          if (personalFallback.status !== STATES.NONE) {
            report = personalFallback;
          }
        }
      }

      return {
        deterministic: true,
        readOnly: true,
        ok: true,
        issueKey: report.scope?.anchorKey || rawIssueKey.toUpperCase(),
        slot: report.slot || 'default',
        status: report.status,
        receiptId: report.merkle?.receiptId || null,
        baselineMerkleRoot: report.merkle?.baselineRoot || null,
        liveMerkleRoot: report.merkle?.currentRoot || null,
        ...(report.status === STATES.CHANGED && report.artifacts?.recoveryDeltaBrief
          ? { recoveryDeltaBrief: report.artifacts.recoveryDeltaBrief }
          : {}),
        prVerificationReceiptMarkdown: report.artifacts?.prReceipt || '',
        agentHandoffContractMarkdown: report.artifacts?.handoffPrompt || '',
      };
    },

    async verifyHandoffReceipt(payload, context) {
      const trusted = extractTrustedMcpPrincipal(payload, context);
      if (!trusted.ok) return untrustedMcpResponse(true);

      const rawIssueKey = typeof payload?.issueKey === 'string' ? payload.issueKey.trim() : '';
      if (!isValidIssueKeyOrId(rawIssueKey)) {
        return {
          deterministic: true,
          readOnly: true,
          verified: false,
          verdict: 'INVALID_INPUT',
          code: REASON_CODES.INCOMPLETE_CONTEXT,
          recommendation: 'Provide a valid Jira issue key (for example, PROJ-123) and receiptMarkdown.',
        };
      }

      const receiptMarkdown =
        typeof payload?.receiptMarkdown === 'string' ? payload.receiptMarkdown : '';
      const slot = typeof payload?.slot === 'string' && payload.slot.trim() ? payload.slot.trim() : null;
      const rawMaxAge = payload?.maxAgeMinutes;
      const maxAgeMinutes =
        rawMaxAge === undefined || rawMaxAge === null ? 240 : Number(rawMaxAge);

      if (!Number.isFinite(maxAgeMinutes) || maxAgeMinutes <= 0 || maxAgeMinutes > 240) {
        return {verified:false, verdict:'INVALID_INPUT',code:'INVALID_MAX_AGE'};
      }
      const cryptoCheck = verifyReceiptMarkdown(receiptMarkdown, {
        maxAgeMinutes,
        expectedIssueKey: rawIssueKey,
        expectedSlot: slot,
      });

      if (!cryptoCheck.ok) {
        return {
          deterministic: true,
          readOnly: true,
          verified: false,
          verdict: 'CRYPTOGRAPHIC_REJECT',
          code: cryptoCheck.code,
          reason: cryptoCheck.reason,
          issueKey: rawIssueKey.toUpperCase(),
        };
      }

      const targetSlot = cryptoCheck.slot || slot || 'default';
      const liveReport = await service.checkContext({
        principal: trusted.principal,
        issueIdOrKey: rawIssueKey,
        slot: targetSlot,
        includeLivePreviews: false,
        actorSource: 'MCP',
        recordAudit: false,
      });

      if (liveReport.status === STATES.NONE) {
        const personalSlot = !isTeamSharedSlot(targetSlot);
        return {
          deterministic: true,
          readOnly: true,
          verified: false,
          verdict: 'NO_REGISTERED_BASELINE',
          code: personalSlot ? 'PERSONAL_SLOT_OR_NO_CHECKPOINT' : 'NO_CHECKPOINT_IN_FORGE_KVS',
          issueKey: liveReport.scope?.anchorKey || rawIssueKey.toUpperCase(),
          slot: targetSlot,
          scopeMode: personalSlot ? 'personal' : 'team',
          receiptId: cryptoCheck.receiptId,
          recommendation: personalSlot
            ? `No baseline exists under your account for personal slot "${targetSlot}". Personal slots ("default", "personal-*") are owner-isolated; capture a team-shared slot such as "coding-agent" or "pre-pr" for cross-teammate PR verification.`
            : 'No registered baseline exists in Forge KVS for this issue and slot. Self-minted receipts without an approved capture are rejected.',
        };
      }

      if (liveReport.status === STATES.UNKNOWN) {
        return {
          deterministic: true,
          readOnly: true,
          verified: false,
          verdict: 'CANNOT_VERIFY_LIVE_GRAPH',
          code: liveReport.reasonCodes?.[0] || REASON_CODES.SOURCE_UNAVAILABLE,
          issueKey: liveReport.scope?.anchorKey || rawIssueKey.toUpperCase(),
          slot: targetSlot,
          receiptId: cryptoCheck.receiptId,
          recommendation: liveReport.recommendation,
        };
      }

      // Colleague PR reviewers verify a teammate's receipt under their own `api.asUser()` permissions:
      // requires `liveReport.status === UNCHANGED`, matching leaf count (blocking odd-leaf malleability),
      // AND either exact live root match OR verified forward inbound blocker completion(s) (`In Progress -> Done`).
      const leafCountMatches = liveReport.merkle?.leafCount === cryptoCheck.leafCount;
      const matchesCurrentUnchanged =
        leafCountMatches &&
        liveReport.status === STATES.SAME &&
        liveReport.merkle?.baselineRoot === cryptoCheck.merkleRoot &&
        liveReport.merkle?.currentRoot === cryptoCheck.merkleRoot;
      const matchesForwardBlockerResolution =
        leafCountMatches &&
        liveReport.status === STATES.SAME &&
        Array.isArray(liveReport.resolvedBlockerIds) &&
        liveReport.resolvedBlockerIds.length > 0 &&
        (liveReport.merkle?.capturedBaselineRoot === cryptoCheck.merkleRoot ||
          isValidForwardBlockerLeafProgression(
            cryptoCheck.leaves,
            liveReport.merkle?.liveLeaves,
            liveReport.resolvedBlockerIds, liveReport.merkle?.capturedLeaves
          ));
      const liveRootMatches = matchesCurrentUnchanged || matchesForwardBlockerResolution;

      if (!liveRootMatches) {
        return {
          deterministic: true,
          readOnly: true,
          verified: false,
          verdict: 'STALE_AGAINST_LIVE_GRAPH',
          code: 'LIVE_GRAPH_DRIFTED_SINCE_RECEIPT',
          issueKey: liveReport.scope?.anchorKey || rawIssueKey.toUpperCase(),
          slot: targetSlot,
          receiptId: cryptoCheck.receiptId,
          receiptMerkleRoot: cryptoCheck.merkleRoot,
          liveMerkleRoot: liveReport.merkle?.currentRoot || null,
          liveStatus: liveReport.status,
          changes: liveReport.changes.map((c) => ({
            kind: c.kind,
            field: c.field,
            ...(c.sourceKey ? { sourceKey: c.sourceKey } : {}),
            ...(c.detail ? { detail: c.detail } : {}),
          })),
          ...(liveReport.artifacts?.recoveryDeltaBrief
            ? { recoveryDeltaBrief: liveReport.artifacts.recoveryDeltaBrief }
            : {}),
          recommendation: liveReport.recommendation,
        };
      }

      // Anti-Side-Slot-Bypass Guard: prevent a rogue agent from minting a receipt on an alternate
      // side slot (e.g. "alt-slot") while an active team lock (e.g. "coding-agent") on the same
      // work item is currently drifted (REVIEW_REQUIRED) or failing closed (CANNOT_VERIFY).
      if (
        liveReport.scope?.anchorId &&
        typeof service.verifyNoBlockingTeamLocks === 'function'
      ) {
        const teamGate = await service.verifyNoBlockingTeamLocks({
          principal: trusted.principal,
          anchorId: liveReport.scope.anchorId,
          excludeSlot: targetSlot,
        });
        if (!teamGate.ok && !teamGate.blockingSlot) return {verified:false, verdict:'CANNOT_VERIFY_LIVE_GRAPH'};
        if (!teamGate.ok && teamGate.blockingSlot) {
          return {
            deterministic: true,
            readOnly: true,
            verified: false,
            verdict: 'ACTIVE_TEAM_LOCK_DRIFTED',
            code: 'OTHER_TEAM_SLOT_BLOCKING_ISSUE',
            issueKey: liveReport.scope?.anchorKey || rawIssueKey.toUpperCase(),
            slot: targetSlot,
            blockingSlot: teamGate.blockingSlot,
            blockingStatus: teamGate.blockingStatus,
            receiptId: cryptoCheck.receiptId,
            recommendation: `Receipt for slot "${targetSlot}" is fresh, but active team lock "${teamGate.blockingSlot}" on this work item is in ${teamGate.blockingStatus} and blocks transition. Review and explicitly align "${teamGate.blockingSlot}" first.`,
          };
        }
      }

      return {
        deterministic: true,
        readOnly: true,
        verified: true,
        verdict: 'LIVE_BASELINE_MATCHED',
        code: 'VERIFIED',
        issueKey: liveReport.scope?.anchorKey || rawIssueKey.toUpperCase(),
        slot: targetSlot,
        receiptId: cryptoCheck.receiptId,
        merkleRoot: cryptoCheck.merkleRoot,
        leafCount: cryptoCheck.leafCount,
        checkedAt: liveReport.checkedAt,
      };
    },
  };
}

// Backwards-compatible factory used by existing contract tests
export function createMcpHandler(service = createCheckpointService()) {
  return createMcpSuite(service).checkContextCheckpoint;
}

const defaultSuite = createMcpSuite();
export const captureContextCheckpoint = defaultSuite.captureContextCheckpoint;
export const checkContextCheckpoint = defaultSuite.checkContextCheckpoint;
export const listProjectCheckpoints = defaultSuite.listProjectCheckpoints;
export const getHandoffReceipt = defaultSuite.getHandoffReceipt;
export const verifyHandoffReceipt = defaultSuite.verifyHandoffReceipt;
