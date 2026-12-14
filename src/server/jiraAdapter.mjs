// User-scoped Jira REST v3 adapter.
// Strictly uses asUser() (never asApp()), requests only summary/description/status/issuelinks,
// enforces concurrency <= 3, timeouts, bounded 429/5xx retry, uniform 403/404 redaction,
// and pre/post anchor TOCTOU verification.
import { isValidIssueId, hashValue, LIMITS, REASON_CODES } from '../core/checkpoint.mjs';

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_RETRY_DELAY_MS = 200;

// Recognized Jira "Blocks" link type signatures (English + common localized Jira defaults)
const BLOCKING_TYPE_NAMES = new Set([
  'blocks',
  'blocking',
  '阻塞',
  'blockiert',
  'bloque',
  'bloquea',
  'ブロック',
]);
const BLOCKING_INWARD_LABELS = new Set([
  'is blocked by',
  'blocked by',
  '被阻塞',
  'wird blockiert von',
  'est bloqué par',
  'es bloqueado por',
]);
const BLOCKING_OUTWARD_LABELS = new Set([
  'blocks',
  '阻塞',
  'blockiert',
  'bloque',
  'bloquea',
]);

export function classifyIssueLink(link, configuredBlockTypeIds = []) {
  if (!link || typeof link !== 'object' || !link.type || typeof link.type !== 'object') {
    return { kind: 'malformed' };
  }
  const typeId = typeof link.type.id === 'string' ? link.type.id.trim() : '';
  const typeName = typeof link.type.name === 'string' ? link.type.name.trim().toLowerCase() : '';
  const inward = typeof link.type.inward === 'string' ? link.type.inward.trim().toLowerCase() : '';
  const outward = typeof link.type.outward === 'string' ? link.type.outward.trim().toLowerCase() : '';

  if (!typeId && !typeName) {
    return { kind: 'malformed' };
  }

  const isBlocking =
    (typeId && configuredBlockTypeIds.includes(typeId)) ||
    BLOCKING_TYPE_NAMES.has(typeName) ||
    BLOCKING_INWARD_LABELS.has(inward) ||
    BLOCKING_OUTWARD_LABELS.has(outward);

  if (!isBlocking) {
    return { kind: 'ignored' };
  }

  const target = link.inwardIssue || link.outwardIssue;
  const direction = link.inwardIssue ? 'is blocked by' : link.outwardIssue ? 'blocks' : null;
  if (!target || typeof target !== 'object' || !direction || !isValidIssueId(String(target.id || ''))) {
    return { kind: 'malformed' };
  }

  return {
    kind: 'blocking',
    id: String(target.id),
    key: typeof target.key === 'string' ? target.key : null,
    direction,
  };
}

async function mapWithConcurrency(items, concurrency, worker) {
  const results = new Array(items.length);
  let nextIndex = 0;
  const laneCount = Math.min(Math.max(1, concurrency), items.length);
  const lanes = Array.from({ length: laneCount }, async () => {
    while (nextIndex < items.length) {
      const idx = nextIndex++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(lanes);
  return results;
}

function withTimeout(promiseFactory, timeoutMs) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      const err = new Error('Jira request timed out');
      err.code = 'ETIMEDOUT';
      reject(err);
    }, timeoutMs);
    Promise.resolve()
      .then(promiseFactory)
      .then(
        (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        (err) => {
          clearTimeout(timer);
          reject(err);
        }
      );
  });
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function createDefaultForgeRequester() {
  const forgeApiMod = await import('@forge/api');
  const api =
    typeof forgeApiMod.asUser === 'function'
      ? forgeApiMod
      : forgeApiMod.default?.default || forgeApiMod.default;
  const route = forgeApiMod.route || forgeApiMod.default?.route;
  return async function requestJiraAsUser(issueIdOrKey, fieldsCsv) {
    // Strictly asUser() — never asApp()
    return api
      .asUser()
      .requestJira(route`/rest/api/3/issue/${issueIdOrKey}?fields=${fieldsCsv}`, {
        headers: { Accept: 'application/json' },
      });
  };
}

function anchorQuickSignature(parsedAnchor) {
  return [
    hashValue(parsedAnchor.summary),
    hashValue(parsedAnchor.description),
    hashValue(parsedAnchor.blockingRefs.map((r) => r.id).sort()),
  ].join(':');
}

export function createJiraAdapter({
  requestIssueAsUser = null,
  configuredBlockTypeIds = [],
  timeoutMs = DEFAULT_TIMEOUT_MS,
  concurrency = DEFAULT_CONCURRENCY,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
} = {}) {
  let cachedRequester = requestIssueAsUser;

  async function getRequester() {
    if (!cachedRequester) {
      cachedRequester = await createDefaultForgeRequester();
    }
    return cachedRequester;
  }

  async function fetchIssueSafe(issueIdOrKey, fieldsCsv) {
    const requester = await getRequester();
    for (let attempt = 0; attempt < 2; attempt++) {
      let response;
      try {
        response = await withTimeout(() => requester(String(issueIdOrKey), fieldsCsv), timeoutMs);
      } catch {
        if (attempt === 0) {
          await sleep(retryDelayMs);
          continue;
        }
        return { ok: false, category: 'transient', reasonCode: REASON_CODES.TRANSIENT_API_ERROR };
      }

      const status = Number(response?.status ?? 0);
      if (status >= 200 && status < 300) {
        try {
          const data = await response.json();
          return { ok: true, data };
        } catch {
          return { ok: false, category: 'malformed', reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
        }
      }

      // Uniform external treatment of 401/403/404 to prevent existence/permission leakage
      if (status === 401 || status === 403 || status === 404) {
        return { ok: false, category: 'unavailable', reasonCode: REASON_CODES.SOURCE_UNAVAILABLE };
      }

      // 429 or 5xx: retry once, then fail closed
      if (status === 429 || status >= 500) {
        if (attempt === 0) {
          await sleep(retryDelayMs);
          continue;
        }
        return { ok: false, category: 'transient', reasonCode: REASON_CODES.TRANSIENT_API_ERROR };
      }

      return { ok: false, category: 'unavailable', reasonCode: REASON_CODES.SOURCE_UNAVAILABLE };
    }
    return { ok: false, category: 'transient', reasonCode: REASON_CODES.TRANSIENT_API_ERROR };
  }

  function parseAnchorPayload(raw) {
    if (!raw || typeof raw !== 'object' || !raw.fields || typeof raw.fields !== 'object') {
      return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
    }
    const id = String(raw.id || '');
    const key = typeof raw.key === 'string' && raw.key.trim() ? raw.key.trim() : null;
    const { summary, description, status, issuelinks } = raw.fields;

    if (!isValidIssueId(id) || typeof summary !== 'string' || !Array.isArray(issuelinks)) {
      return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
    }

    const statusId = status && typeof status.id === 'string' ? status.id : null;
    const statusName = status && typeof status.name === 'string' ? status.name : null;

    const byId = new Map();
    let ignoredNonBlockingCount = 0;

    for (const link of issuelinks) {
      const classified = classifyIssueLink(link, configuredBlockTypeIds);
      if (classified.kind === 'malformed') {
        return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
      }
      if (classified.kind === 'ignored') {
        ignoredNonBlockingCount += 1;
        continue;
      }
      if (classified.id === id) {
        continue; // ignore self-link if present
      }
      if (!byId.has(classified.id)) {
        byId.set(classified.id, {
          id: classified.id,
          key: classified.key,
          directions: new Set([classified.direction]),
        });
      } else {
        byId.get(classified.id).directions.add(classified.direction);
      }
    }

    const blockingRefs = Array.from(byId.values())
      .map((entry) => ({
        id: entry.id,
        key: entry.key,
        direction: Array.from(entry.directions).sort().join(', '),
      }))
      .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

    if (blockingRefs.length > LIMITS.MAX_DEPENDENCIES) {
      return {
        ok: false,
        reasonCode: REASON_CODES.DEPENDENCY_LIMIT_EXCEEDED,
        anchorMeta: { id, key, summary, statusId, statusName },
      };
    }

    return {
      ok: true,
      anchor: {
        id,
        key,
        summary,
        description: description ?? null,
        statusId,
        statusName,
        blockingRefs,
        ignoredNonBlockingCount,
      },
    };
  }

  function parseDependencyPayload(raw, fallbackRef) {
    if (!raw || typeof raw !== 'object' || !raw.fields || typeof raw.fields !== 'object') {
      return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
    }
    const id = String(raw.id || '');
    const key =
      typeof raw.key === 'string' && raw.key.trim() ? raw.key.trim() : fallbackRef?.key ?? null;
    const { summary, description, status } = raw.fields;
    const statusId = status && typeof status.id === 'string' ? status.id.trim() : '';
    const statusName = status && typeof status.name === 'string' ? status.name.trim() : '';

    if (!isValidIssueId(id) || typeof summary !== 'string' || !statusId) {
      return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
    }

    return {
      ok: true,
      dependency: {
        id,
        key,
        direction: fallbackRef?.direction || 'blocks',
        summary,
        description: description ?? null,
        statusId,
        statusName: statusName || statusId,
      },
    };
  }

  return {
    /**
     * Loads anchor issue + direct blocking dependencies under caller's asUser() permissions,
     * optionally probes missing baseline dependency IDs to separate genuine unlink from 403/404,
     * and re-reads the anchor at the end to detect mid-flight TOCTOU modifications.
     */
    async loadLiveContext(issueIdOrKey, { previousDependencyIds = [] } = {}) {
      const firstAnchorResp = await fetchIssueSafe(
        issueIdOrKey,
        'summary,description,status,issuelinks'
      );
      if (!firstAnchorResp.ok) {
        const reasonCode =
          firstAnchorResp.category === 'transient'
            ? REASON_CODES.TRANSIENT_API_ERROR
            : REASON_CODES.ANCHOR_UNAVAILABLE;
        return { ok: false, reasonCode };
      }

      const parsedFirst = parseAnchorPayload(firstAnchorResp.data);
      if (!parsedFirst.ok) {
        return {
          ok: false,
          reasonCode: parsedFirst.reasonCode,
          anchorMeta: parsedFirst.anchorMeta || null,
        };
      }

      const anchor = parsedFirst.anchor;
      const sigBefore = anchorQuickSignature(anchor);

      // Fetch full fields (including description) for each selected blocking dependency
      const depResults = await mapWithConcurrency(
        anchor.blockingRefs,
        concurrency,
        async (ref) => {
          const resp = await fetchIssueSafe(ref.id, 'summary,description,status');
          if (!resp.ok) {
            return { ok: false, reasonCode: resp.reasonCode };
          }
          return parseDependencyPayload(resp.data, ref);
        }
      );

      for (const depRes of depResults) {
        if (!depRes.ok) {
          return {
            ok: false,
            reasonCode: depRes.reasonCode,
            anchorMeta: {
              id: anchor.id,
              key: anchor.key,
              summary: anchor.summary,
              statusId: anchor.statusId,
              statusName: anchor.statusName,
            },
          };
        }
      }

      const dependencies = depResults.map((r) => r.dependency);
      const currentDepIdSet = new Set(dependencies.map((d) => d.id));

      // Probe any baseline dependencies no longer attached to anchor to check if caller can still read them
      const missingOldIds = Array.from(
        new Set((previousDependencyIds || []).filter((id) => isValidIssueId(id) && !currentDepIdSet.has(id)))
      );

      const verifiedRemovedIds = [];
      if (missingOldIds.length > 0) {
        const probeResults = await mapWithConcurrency(missingOldIds, concurrency, async (oldId) => {
          const probe = await fetchIssueSafe(oldId, 'summary');
          return { oldId, probe };
        });

        for (const { oldId, probe } of probeResults) {
          if (probe.ok) {
            verifiedRemovedIds.push(oldId);
          } else if (probe.category === 'transient') {
            return {
              ok: false,
              reasonCode: REASON_CODES.TRANSIENT_API_ERROR,
              anchorMeta: {
                id: anchor.id,
                key: anchor.key,
                summary: anchor.summary,
              },
            };
          }
          // If 403/404 ('unavailable'), we intentionally omit oldId from verifiedRemovedIds
          // so core.check fails closed with SOURCE_UNAVAILABLE without leaking oldId.
        }
      }

      // Post-read TOCTOU guard: re-read anchor and confirm scoped anchor fields + link set stayed stable
      const secondAnchorResp = await fetchIssueSafe(
        anchor.id,
        'summary,description,status,issuelinks'
      );
      if (!secondAnchorResp.ok) {
        const reasonCode =
          secondAnchorResp.category === 'transient'
            ? REASON_CODES.TRANSIENT_API_ERROR
            : REASON_CODES.ANCHOR_UNAVAILABLE;
        return { ok: false, reasonCode };
      }

      const parsedSecond = parseAnchorPayload(secondAnchorResp.data);
      if (!parsedSecond.ok || anchorQuickSignature(parsedSecond.anchor) !== sigBefore) {
        return {
          ok: false,
          reasonCode: REASON_CODES.CONCURRENT_MODIFICATION,
          anchorMeta: {
            id: anchor.id,
            key: anchor.key,
            summary: anchor.summary,
          },
        };
      }

      return {
        ok: true,
        contextInput: {
          complete: true,
          id: anchor.id,
          summary: anchor.summary,
          description: anchor.description,
          dependencies: dependencies.map((d) => ({
            id: d.id,
            summary: d.summary,
            description: d.description,
            statusId: d.statusId,
          })),
        },
        liveView: {
          anchor: {
            id: anchor.id,
            key: anchor.key,
            summary: anchor.summary,
            descriptionPreview: summarizeDescriptionForDisplay(anchor.description),
            statusName: anchor.statusName,
            ignoredNonBlockingCount: anchor.ignoredNonBlockingCount,
          },
          dependencies: dependencies.map((d) => ({
            id: d.id,
            key: d.key,
            direction: d.direction,
            summary: d.summary,
            statusName: d.statusName,
            descriptionPreview: summarizeDescriptionForDisplay(d.description),
          })),
        },
        verifiedRemovedIds,
      };
    },
  };
}

/**
 * Extracts plain-text preview (max 240 chars) from Jira ADF or plain string for safe text-only UI rendering.
 * Never returns HTML; UI renders strictly as escaped text nodes.
 */
export function summarizeDescriptionForDisplay(description, maxLen = 240) {
  if (description === null || description === undefined) return '(Empty description)';
  let rawText = '';
  if (typeof description === 'string') {
    rawText = description;
  } else if (typeof description === 'object') {
    const chunks = [];
    const walk = (node, depth = 0) => {
      if (!node || typeof node !== 'object' || depth > 24 || chunks.join(' ').length > maxLen * 2) {
        return;
      }
      if (typeof node.text === 'string') {
        chunks.push(node.text);
      }
      if (node.attrs && typeof node.attrs.url === 'string') {
        chunks.push(node.attrs.url);
      }
      if (Array.isArray(node.content)) {
        for (const child of node.content) walk(child, depth + 1);
      }
    };
    walk(description);
    rawText = chunks.join(' ');
  }
  const collapsed = rawText.replace(/\s+/g, ' ').trim();
  if (!collapsed) return '(Structured non-text content)';
  return collapsed.length > maxLen ? `${collapsed.slice(0, maxLen)}…` : collapsed;
}
