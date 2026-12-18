// Evaluates Context Checkpoint against two simplified synthetic baselines across 36 frozen scenarios:
// 1. Static Handoff Baseline (no re-check after handoff -> never alerts)
// 2. Anchor `updated`-timestamp Heuristic Baseline (alerts iff anchor.updated changed and anchor is readable)
// 3. Context Checkpoint Full Cross-Product Service Stack (Jira + Structural ADF + Confluence Specs)
import { SYNTHETIC_36_SCENARIOS } from '../fixtures/synthetic_24_scenarios.mjs';
import { createCheckpointStore } from '../src/server/checkpointStore.mjs';
import { createConfluenceAdapter } from '../src/server/confluenceAdapter.mjs';
import { createJiraAdapter } from '../src/server/jiraAdapter.mjs';
import { createCheckpointService } from '../src/server/service.mjs';

function buildScenarioAdapters(scenarioState, getPhase) {
  let firstCheckAnchorReadDone = false;

  async function requestIssueAsUser(issueIdOrKey, fieldsCsv) {
    const phase = getPhase();
    const db = phase === 'handoff' ? scenarioState.issuesAtHandoff : scenarioState.issuesAtCheck;
    const allowed =
      phase === 'handoff' ? null : new Set(scenarioState.allowedIssueIdsAtCheck || []);

    if (phase === 'check' && scenarioState.httpFailureAtCheck) {
      const { target, status } = scenarioState.httpFailureAtCheck;
      if (target === 'ALL' || target === String(issueIdOrKey)) {
        return { status, async json() { return { message: 'Synthetic fault' }; } };
      }
    }

    const found =
      db[issueIdOrKey] ||
      Object.values(db).find((it) => it.key.toUpperCase() === String(issueIdOrKey).toUpperCase());

    if (!found) return { status: 404, async json() { return { message: 'Not found' }; } };
    if (allowed && !allowed.has(found.id)) {
      return { status: 403, async json() { return { message: 'Forbidden' }; } };
    }

    const fields = {};
    for (const f of fieldsCsv.split(',').map((x) => x.trim())) {
      if (f === 'issuelinks' && Array.isArray(found.fields.issuelinks)) {
        fields.issuelinks = found.fields.issuelinks.filter((lnk) => {
          const t = lnk.inwardIssue || lnk.outwardIssue;
          if (!t) return true;
          return Boolean(db[t.id]) && (!allowed || allowed.has(t.id));
        });
      } else {
        fields[f] = structuredClone(found.fields[f]);
      }
    }

    const snapshotCopy = { id: found.id, key: found.key, fields };

    if (
      phase === 'check' &&
      found.id === '10001' &&
      scenarioState.toctouMutateAnchorSummary &&
      !firstCheckAnchorReadDone
    ) {
      firstCheckAnchorReadDone = true;
      db['10001'].fields.summary += ' [concurrent edit]';
    }

    return { status: 200, async json() { return snapshotCopy; } };
  }

  async function requestRemoteLinksAsUser() {
    const phase = getPhase();
    const list =
      phase === 'handoff' ? scenarioState.remoteLinksAtHandoff : scenarioState.remoteLinksAtCheck;
    return { status: 200, async json() { return structuredClone(list || []); } };
  }

  async function requestPageAsUser(pageId) {
    const phase = getPhase();
    const db =
      phase === 'handoff' ? scenarioState.confluenceAtHandoff : scenarioState.confluenceAtCheck;
    const allowed =
      phase === 'handoff' ? null : new Set(scenarioState.allowedConfluenceIdsAtCheck || []);

    if (phase === 'check' && scenarioState.confluenceFailureAtCheck) {
      const { target, status } = scenarioState.confluenceFailureAtCheck;
      if (target === 'ALL' || target === String(pageId)) {
        return { status, async json() { return { message: 'Synthetic Confluence fault' }; } };
      }
    }

    const found = db?.[String(pageId)];
    if (!found) return { status: 404, async json() { return { message: 'Not found' }; } };
    if (allowed && !allowed.has(String(pageId))) {
      return { status: 403, async json() { return { message: 'Forbidden' }; } };
    }

    return { status: 200, async json() { return {body: {atlas_doc_format:{value:{type:'doc',version:1,content:[]}}}, ...structuredClone(found)}; } };
  }

  const confluenceAdapter = createConfluenceAdapter({
    requestPageAsUser,
    retryDelayMs: 2,
    timeoutMs: 500,
  });

  return createJiraAdapter({
    requestIssueAsUser,
    requestRemoteLinksAsUser,
    confluenceAdapter,
    retryDelayMs: 2,
    timeoutMs: 500,
  });
}

function computeBinaryAlertMetrics(rows, pickAlertFlag) {
  let tp = 0;
  let fp = 0;
  let tn = 0;
  let fn = 0;
  for (const r of rows) {
    const actualAlert = r.expectedAlertRequired;
    const predictedAlert = pickAlertFlag(r);
    if (actualAlert && predictedAlert) tp += 1;
    else if (!actualAlert && predictedAlert) fp += 1;
    else if (!actualAlert && !predictedAlert) tn += 1;
    else fn += 1;
  }
  const precision = tp + fp === 0 ? 0 : tp / (tp + fp);
  const recall = tp + fn === 0 ? 0 : tp / (tp + fn);
  return { tp, fp, tn, fn, precision, recall };
}

export async function runSyntheticBenchmark() {
  const rows = [];

  for (const scenario of SYNTHETIC_36_SCENARIOS) {
    let phase = 'handoff';
    let clockMs = Date.parse(scenario.state.handoffIso);
    const memMap = new Map();
    const kvsClient = {
      async get(k) { return memMap.has(k) ? structuredClone(memMap.get(k)) : undefined; },
      async set(k, v) { memMap.set(k, structuredClone(v)); },
      async delete(k) { memMap.delete(k); },
    };

    const store = createCheckpointStore({ kvsClient, now: () => clockMs });
    const jiraAdapter = buildScenarioAdapters(scenario.state, () => phase);
    const service = createCheckpointService({ permissionFor:async()=>({edit:true}),
      store,
      jiraAdapter,
      now: () => new Date(clockMs),
    });

    const principal = { accountId: 'eval-user-1', installScope: 'eval-site-1' };
    const captureRes = await service.captureCheckpoint({
      principal,
      trustedAnchorId: '10001',
    });
    if (!captureRes.ok) {
      throw new Error(`Unexpected handoff capture failure in ${scenario.id}: ${captureRes.errorCode}`);
    }

    phase = 'check';
    clockMs = Date.parse(scenario.state.checkIso);
    const checkReport = await service.checkContext({
      principal,
      trustedAnchorId: '10001',
      issueIdOrKey: '10001',
    });

    const staticBaselineStatus = 'UNCHANGED';

    let updatedHeuristicStatus = 'UNCHANGED';
    const anchorAccessible =
      scenario.state.allowedIssueIdsAtCheck.includes('10001') &&
      scenario.state.httpFailureAtCheck?.target !== 'ALL';
    if (!anchorAccessible) {
      updatedHeuristicStatus = 'CANNOT_VERIFY';
    } else if (scenario.state.anchorUpdatedAtCheck !== scenario.state.anchorUpdatedAtHandoff) {
      updatedHeuristicStatus = 'REVIEW_REQUIRED';
    }

    rows.push({
      id: scenario.id,
      group: scenario.group,
      title: scenario.title,
      expectedStatus: scenario.expectedStatus,
      expectedAlertRequired: scenario.expectedAlertRequired,
      checkpointStatus: checkReport.status,
      checkpointReasons: checkReport.reasonCodes,
      exactMatch: checkReport.status === scenario.expectedStatus,
      staticBaselineStatus,
      updatedHeuristicStatus,
    });
  }

  const exact3WayMatches = rows.filter((r) => r.exactMatch).length;
  const unknownRows = rows.filter((r) => r.expectedStatus === 'CANNOT_VERIFY');
  const safeUnknownCount = unknownRows.filter((r) => r.checkpointStatus === 'CANNOT_VERIFY').length;
  const unsafeGreenOnUnknown = unknownRows.filter((r) => r.checkpointStatus === 'UNCHANGED').length;

  return {
    syntheticOnly: true,
    totalScenarios: rows.length,
    exact3WayMatches,
    safeUnknownCount,
    totalUnknownScenarios: unknownRows.length,
    unsafeGreenOnUnknown,
    metrics: {
      contextCheckpoint: computeBinaryAlertMetrics(rows, (r) => r.checkpointStatus !== 'UNCHANGED'),
      staticHandoffBaseline: computeBinaryAlertMetrics(rows, (r) => r.staticBaselineStatus !== 'UNCHANGED'),
      anchorUpdatedBaseline: computeBinaryAlertMetrics(rows, (r) => r.updatedHeuristicStatus !== 'UNCHANGED'),
    },
    failures: rows.filter((r) => !r.exactMatch),
    rows,
  };
}

if (process.argv[1]?.endsWith('run-benchmark.mjs')) {
  const summary = await runSyntheticBenchmark();
  console.log(
    JSON.stringify(
      {
        syntheticOnly: summary.syntheticOnly,
        totalScenarios: summary.totalScenarios,
        exact3WayMatches: summary.exact3WayMatches,
        safeUnknownHandling: `${summary.safeUnknownCount}/${summary.totalUnknownScenarios}`,
        unsafeGreenOnUnknown: summary.unsafeGreenOnUnknown,
        metrics: summary.metrics,
        failures: summary.failures,
      },
      null,
      2
    )
  );
}
