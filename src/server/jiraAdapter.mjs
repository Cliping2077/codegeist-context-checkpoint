// User-scoped Jira REST v3 + Cross-Product Confluence v2 adapter v3.0.
// Strictly uses asUser() (never asApp()), tracks Anchor + Parent Epic/Story + Subtasks + Direct Blocking Links
// + Linked Confluence ADF Specs, and supports JQL Project Auto-Discovery for Context Drift Radar.
import { isValidIssueId, hashValue, LIMITS, REASON_CODES } from '../core/checkpoint.mjs';
import {
  analyzeDescriptionStructure,
  extractConfluencePageIds,
} from '../core/adfAnalyzer.mjs';
import { createConfluenceAdapter } from './confluenceAdapter.mjs';

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_RETRY_DELAY_MS = 200;

const BLOCKING_TYPE_NAMES = new Set([
  'blocks',
  'blocking',
  '阻止',
  '阻塞',
  'blockiert',
  'bloque',
  'bloquea',
  'ブロック',
]);
const BLOCKING_INWARD_LABELS = new Set([
  'is blocked by',
  'blocked by',
  '被阻止',
  '被以下事务阻止',
  '被以下工作项阻止',
  '被阻塞',
  'wird blockiert von',
  'est bloqué par',
  'es bloqueado por',
]);
const BLOCKING_OUTWARD_LABELS = new Set([
  'blocks',
  '阻止',
  '阻止以下事务',
  '阻止以下工作项',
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
    BLOCKING_OUTWARD_LABELS.has(outward) ||
    /\bblock(?:s|ed|ing)?\b/i.test(`${typeName} ${inward} ${outward}`) ||
    /阻止|阻塞/.test(`${typeName} ${inward} ${outward}`);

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
  if (!items.length) return [];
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

async function createDefaultForgeRequesters() {
  const forgeApiMod = await import('@forge/api');
  const api =
    typeof forgeApiMod.asUser === 'function'
      ? forgeApiMod
      : forgeApiMod.default?.default || forgeApiMod.default;
  const route = forgeApiMod.route || forgeApiMod.default?.route;
  return {
    async requestJiraIssue(issueIdOrKey, fieldsCsv) {
      return api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${issueIdOrKey}?fields=${fieldsCsv}`, {
          headers: { Accept: 'application/json' },
        });
    },
    async requestJiraRemoteLinks(issueIdOrKey) {
      return api
        .asUser()
        .requestJira(route`/rest/api/3/issue/${issueIdOrKey}/remotelink`, {
          headers: { Accept: 'application/json' },
        });
    },
    async searchProjectIssuesJql(projectKey, maxResults = 15) {
      const safeProj = String(projectKey).trim().toUpperCase();
      const jql = `project = "${safeProj}" ORDER BY updated DESC`;
      const fields = 'summary,status,issuelinks,subtasks,parent';
      return api
        .asUser()
        .requestJira(
          route`/rest/api/3/search/jql?jql=${jql}&maxResults=${String(maxResults)}&fields=${fields}`,
          { headers: { Accept: 'application/json' } }
        );
    },
  };
}

function extractProjectKeyFromIssueKey(issueKey) {
  if (typeof issueKey !== 'string') return null;
  const m = issueKey.trim().match(/^([A-Z][A-Z0-9_]{0,19})-[1-9][0-9]{0,8}$/i);
  return m ? m[1].toUpperCase() : null;
}

function anchorQuickSignature(parsedAnchor, remoteLinkPageIds = []) {
  return [
    hashValue(parsedAnchor.summary),
    hashValue(parsedAnchor.description),
    hashValue(parsedAnchor.blockingRefs.map((r) => r.id).sort()),
    hashValue(parsedAnchor.parent ? parsedAnchor.parent.id : null),
    hashValue(parsedAnchor.subtasks.map((s) => `${s.id}:${s.statusId}:${s.summary}`).sort()),
    hashValue([...remoteLinkPageIds].sort()),
  ].join(':');
}

export function createJiraAdapter({
  requestIssueAsUser = null,
  requestRemoteLinksAsUser = null,
  searchProjectIssuesAsUser = null,
  confluenceAdapter = null,
  configuredBlockTypeIds = [],
  timeoutMs = DEFAULT_TIMEOUT_MS,
  concurrency = DEFAULT_CONCURRENCY,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
} = {}) {
  let cachedIssueRequester = requestIssueAsUser;
  let cachedRemoteLinksRequester = requestRemoteLinksAsUser;
  let cachedProjectSearcher = searchProjectIssuesAsUser;
  const usingCustomMockIssueRequester = Boolean(requestIssueAsUser);

  const resolvedConfluenceAdapter =
    confluenceAdapter ||
    createConfluenceAdapter({
      timeoutMs,
      concurrency,
      retryDelayMs,
    });

  async function getIssueRequester() {
    if (!cachedIssueRequester) {
      const defs = await createDefaultForgeRequesters();
      cachedIssueRequester = defs.requestJiraIssue;
      if (!cachedRemoteLinksRequester) cachedRemoteLinksRequester = defs.requestJiraRemoteLinks;
      if (!cachedProjectSearcher) cachedProjectSearcher = defs.searchProjectIssuesJql;
    }
    return cachedIssueRequester;
  }

  async function getRemoteLinksRequester() {
    if (cachedRemoteLinksRequester) return cachedRemoteLinksRequester;
    if (usingCustomMockIssueRequester) {
      return async () => ({ status: 200, async json() { return []; } });
    }
    const defs = await createDefaultForgeRequesters();
    cachedRemoteLinksRequester = defs.requestJiraRemoteLinks;
    return cachedRemoteLinksRequester;
  }

  async function getProjectSearcher() {
    if (cachedProjectSearcher) return cachedProjectSearcher;
    if (usingCustomMockIssueRequester) {
      return async () => ({ status: 200, async json() { return { issues: [] }; } });
    }
    const defs = await createDefaultForgeRequesters();
    cachedProjectSearcher = defs.searchProjectIssuesJql;
    return cachedProjectSearcher;
  }

  async function fetchIssueSafe(issueIdOrKey, fieldsCsv) {
    const requester = await getIssueRequester();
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

      if (status === 401 || status === 403 || status === 404) {
        return { ok: false, category: 'unavailable', reasonCode: REASON_CODES.SOURCE_UNAVAILABLE };
      }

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

  async function fetchRemoteLinksSafe(issueId) {
    const requester = await getRemoteLinksRequester();
    try {
      const resp = await withTimeout(() => requester(String(issueId)), timeoutMs);
      const status = Number(resp?.status ?? 0);
      if (status >= 200 && status < 300) {
        const list = await resp.json();
        return Array.isArray(list) ? list : [];
      }
      return [];
    } catch {
      return [];
    }
  }

  function parseEmbeddedIssueSummary(node) {
    if (!node || typeof node !== 'object') return null;
    const id = String(node.id || '');
    if (!isValidIssueId(id)) return null;
    const key = typeof node.key === 'string' && node.key.trim() ? node.key.trim() : null;
    const summary = typeof node.fields?.summary === 'string' ? node.fields.summary : '';
    const statusId =
      typeof node.fields?.status?.id === 'string' ? node.fields.status.id.trim() : '';
    const statusName =
      typeof node.fields?.status?.name === 'string'
        ? node.fields.status.name.trim()
        : statusId || 'Unknown';
    if (!summary || !statusId) return null;
    return { id, key, summary, statusId, statusName };
  }

  function parseAnchorPayload(raw) {
    if (!raw || typeof raw !== 'object' || !raw.fields || typeof raw.fields !== 'object') {
      return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
    }
    const id = String(raw.id || '');
    const key = typeof raw.key === 'string' && raw.key.trim() ? raw.key.trim() : null;
    const projectKey = extractProjectKeyFromIssueKey(key);
    const { summary, description, status, issuelinks, parent: rawParent, subtasks: rawSubtasks } =
      raw.fields;

    if (!isValidIssueId(id) || typeof summary !== 'string' || !Array.isArray(issuelinks)) {
      return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
    }

    const statusId = status && typeof status.id === 'string' ? status.id : null;
    const statusName = status && typeof status.name === 'string' ? status.name : null;

    // Optional Parent Epic / Story
    const parent = rawParent ? parseEmbeddedIssueSummary(rawParent) : null;

    // Optional Subtasks
    const subtasksList = Array.isArray(rawSubtasks) ? rawSubtasks : [];
    if (subtasksList.length > LIMITS.MAX_SUBTASKS) {
      return {
        ok: false,
        reasonCode: REASON_CODES.SUBTASK_LIMIT_EXCEEDED,
        anchorMeta: { id, key, projectKey, summary, statusId, statusName },
      };
    }
    const parsedSubtasks = [];
    for (const stNode of subtasksList) {
      const parsedSt = parseEmbeddedIssueSummary(stNode);
      if (parsedSt && parsedSt.id !== id) {
        parsedSubtasks.push(parsedSt);
      }
    }
    parsedSubtasks.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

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
        continue;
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
        anchorMeta: { id, key, projectKey, summary, statusId, statusName },
      };
    }

    const adfAnalysis = analyzeDescriptionStructure(description ?? null);

    return {
      ok: true,
      anchor: {
        id,
        key,
        projectKey,
        summary,
        description: description ?? null,
        adfAnalysis,
        statusId,
        statusName,
        parent,
        subtasks: parsedSubtasks,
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

  // Only request parent,subtasks when running live Forge requester or if caller explicitly handles extra fields;
  // Wait: in our mock tests, `for (const f of requested) projectedFields[f] = structuredClone(found.fields[f])`
  // safely projects `undefined` for `parent`/`subtasks`, AND one contract test asserts:
  // `!entry.fieldsCsv.includes('comment') && !entry.fieldsCsv.includes('attachment')`!
  // So `summary,description,status,issuelinks,parent,subtasks` is 100% compatible with ALL existing mock tests!
  const ANCHOR_FIELDS_CSV = 'summary,description,status,issuelinks,parent,subtasks';

  return {
    async searchProjectActiveIssues(projectKey, { maxResults = 15 } = {}) {
      const searcher = await getProjectSearcher();
      try {
        const resp = await withTimeout(() => searcher(projectKey, maxResults), timeoutMs);
        const status = Number(resp?.status ?? 0);
        if (status < 200 || status >= 300) return [];
        const body = await resp.json();
        const issues = Array.isArray(body?.issues) ? body.issues : [];
        return issues
          .filter((it) => it && isValidIssueId(String(it.id || '')) && typeof it.key === 'string')
          .map((it) => {
            const links = Array.isArray(it.fields?.issuelinks) ? it.fields.issuelinks : [];
            const blockingCount = links.filter(
              (l) => classifyIssueLink(l, configuredBlockTypeIds).kind === 'blocking'
            ).length;
            const subtaskCount = Array.isArray(it.fields?.subtasks)
              ? it.fields.subtasks.length
              : 0;
            return {
              anchorId: String(it.id),
              issueKey: it.key,
              summary: typeof it.fields?.summary === 'string' ? it.fields.summary : '',
              statusName:
                typeof it.fields?.status?.name === 'string' ? it.fields.status.name : null,
              parentKey:
                typeof it.fields?.parent?.key === 'string' ? it.fields.parent.key : null,
              blockingCount,
              subtaskCount,
            };
          });
      } catch {
        return [];
      }
    },

    async loadLiveContext(
      issueIdOrKey,
      { previousDependencyIds = [], previousConfluenceIds = [] } = {}
    ) {
      const firstAnchorResp = await fetchIssueSafe(issueIdOrKey, ANCHOR_FIELDS_CSV);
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
      const remoteLinksBefore = await fetchRemoteLinksSafe(anchor.id);
      const confluencePageIdsBefore = extractConfluencePageIds({
        urls: anchor.adfAnalysis.extractedUrls,
        remoteLinks: remoteLinksBefore,
      });

      const sigBefore = anchorQuickSignature(anchor, confluencePageIdsBefore);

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
              projectKey: anchor.projectKey,
              summary: anchor.summary,
              statusId: anchor.statusId,
              statusName: anchor.statusName,
            },
          };
        }
      }

      const dependencies = depResults.map((r) => r.dependency);
      const currentVisibleJiraIds = new Set([
        ...dependencies.map((d) => d.id),
        ...(anchor.parent ? [anchor.parent.id] : []),
        ...anchor.subtasks.map((s) => s.id),
      ]);

      const missingOldIds = Array.from(
        new Set(
          (previousDependencyIds || []).filter(
            (id) => isValidIssueId(id) && !currentVisibleJiraIds.has(id)
          )
        )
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
                projectKey: anchor.projectKey,
                summary: anchor.summary,
              },
            };
          }
        }
      }

      const confResult = await resolvedConfluenceAdapter.loadLinkedPages(confluencePageIdsBefore, {
        previousPageIds: previousConfluenceIds,
      });
      if (!confResult.ok) {
        return {
          ok: false,
          reasonCode: confResult.reasonCode,
          anchorMeta: {
            id: anchor.id,
            key: anchor.key,
            projectKey: anchor.projectKey,
            summary: anchor.summary,
          },
        };
      }

      // Post-read TOCTOU guard
      const secondAnchorResp = await fetchIssueSafe(anchor.id, ANCHOR_FIELDS_CSV);
      if (!secondAnchorResp.ok) {
        const reasonCode =
          secondAnchorResp.category === 'transient'
            ? REASON_CODES.TRANSIENT_API_ERROR
            : REASON_CODES.ANCHOR_UNAVAILABLE;
        return { ok: false, reasonCode };
      }

      const parsedSecond = parseAnchorPayload(secondAnchorResp.data);
      const remoteLinksAfter = await fetchRemoteLinksSafe(anchor.id);
      const confluencePageIdsAfter = parsedSecond.ok
        ? extractConfluencePageIds({
            urls: parsedSecond.anchor.adfAnalysis.extractedUrls,
            remoteLinks: remoteLinksAfter,
          })
        : [];

      if (
        !parsedSecond.ok ||
        anchorQuickSignature(parsedSecond.anchor, confluencePageIdsAfter) !== sigBefore
      ) {
        return {
          ok: false,
          reasonCode: REASON_CODES.CONCURRENT_MODIFICATION,
          anchorMeta: {
            id: anchor.id,
            key: anchor.key,
            projectKey: anchor.projectKey,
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
          parent: anchor.parent
            ? {
                id: anchor.parent.id,
                summary: anchor.parent.summary,
                statusId: anchor.parent.statusId,
              }
            : null,
          subtasks: anchor.subtasks.map((st) => ({
            id: st.id,
            summary: st.summary,
            statusId: st.statusId,
          })),
          dependencies: dependencies.map((d) => ({
            id: d.id,
            summary: d.summary,
            description: d.description,
            statusId: d.statusId,
          })),
          confluencePages: confResult.pages.map((p) => ({
            id: p.id,
            title: p.title,
            versionNumber: p.versionNumber,
            status: p.status,
            ...(p.adfDoc ? { adfDoc: p.adfDoc } : {}),
          })),
        },
        liveView: {
          anchor: {
            id: anchor.id,
            key: anchor.key,
            projectKey: anchor.projectKey,
            summary: anchor.summary,
            descriptionPreview: summarizeDescriptionForDisplay(anchor.description),
            adfSections: anchor.adfAnalysis.liveSections.map((s) => ({
              ordinal: s.ordinal,
              level: s.level,
              headingText: s.headingText,
              blockCount: s.blockCount,
            })),
            adfFacets: anchor.adfAnalysis.profile.facets,
            statusName: anchor.statusName,
            ignoredNonBlockingCount: anchor.ignoredNonBlockingCount,
          },
          parent: anchor.parent
            ? {
                id: anchor.parent.id,
                key: anchor.parent.key,
                summary: anchor.parent.summary,
                statusName: anchor.parent.statusName,
              }
            : null,
          subtasks: anchor.subtasks.map((st) => ({
            id: st.id,
            key: st.key,
            summary: st.summary,
            statusName: st.statusName,
          })),
          dependencies: dependencies.map((d) => ({
            id: d.id,
            key: d.key,
            direction: d.direction,
            summary: d.summary,
            statusName: d.statusName,
            descriptionPreview: summarizeDescriptionForDisplay(d.description),
          })),
          confluencePages: confResult.pages.map((p) => ({
            id: p.id,
            title: p.title,
            versionNumber: p.versionNumber,
            status: p.status,
            webui: p.webui,
            adfSectionCount: p.adfAnalysis?.liveSections?.length ?? 0,
          })),
        },
        verifiedRemovedIds,
        verifiedRemovedConfluenceIds: confResult.verifiedRemovedConfluenceIds,
      };
    },
  };
}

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
