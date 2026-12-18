// User-scoped Confluence Cloud REST v2 adapter (`api.asUser().requestConfluence`).
// Fetches page metadata + optional `atlas_doc_format` body via asUser() to compute structural ADF
// section/table/codeBlock/checklist fingerprints across Confluence specs while storing ZERO raw prose!
import { isValidIssueId, LIMITS, REASON_CODES } from '../core/checkpoint.mjs';
import { analyzeDescriptionStructure } from '../core/adfAnalyzer.mjs';

const DEFAULT_TIMEOUT_MS = 8_000;
const DEFAULT_CONCURRENCY = 3;
const DEFAULT_RETRY_DELAY_MS = 200;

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
      const err = new Error('Confluence request timed out');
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

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function createDefaultConfluenceRequester() {
  const forgeApiMod = await import('@forge/api');
  const api =
    typeof forgeApiMod.asUser === 'function'
      ? forgeApiMod
      : forgeApiMod.default?.default || forgeApiMod.default;
  const route = forgeApiMod.route || forgeApiMod.default?.route;
  return async function requestPageAsUser(pageId, includeAdfBody = true) {
    // Strictly asUser() — never asApp()
    const targetRoute = includeAdfBody
      ? route`/wiki/api/v2/pages/${pageId}?body-format=atlas_doc_format`
      : route`/wiki/api/v2/pages/${pageId}`;
    return api.asUser().requestConfluence(targetRoute, {
      headers: { Accept: 'application/json' },
    });
  };
}

function parseConfluenceAdfBody(raw) {
  const adfValue = raw?.body?.atlas_doc_format?.value;
  if (!adfValue) return null;
  if (typeof adfValue === 'object') return adfValue;
  if (typeof adfValue === 'string') {
    try {
      return JSON.parse(adfValue);
    } catch {
      return null;
    }
  }
  return null;
}

export function createConfluenceAdapter({
  requestPageAsUser = null,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  concurrency = DEFAULT_CONCURRENCY,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
} = {}) {
  let cachedRequester = requestPageAsUser;

  async function getRequester() {
    if (!cachedRequester) {
      cachedRequester = await createDefaultConfluenceRequester();
    }
    return cachedRequester;
  }

  async function fetchPageSafe(pageId, includeAdfBody = true, effectiveTimeoutMs = timeoutMs) {
    const requester = await getRequester();
    for (let attempt = 0; attempt < 2; attempt++) {
      let response;
      try {
        response = await withTimeout(
          () => requester(String(pageId), includeAdfBody),
          effectiveTimeoutMs
        );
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
        return {
          ok: false,
          category: 'unavailable',
          reasonCode: REASON_CODES.CONFLUENCE_SOURCE_UNAVAILABLE,
        };
      }

      if (status === 429 || status >= 500) {
        if (attempt === 0) {
          await sleep(retryDelayMs);
          continue;
        }
        return { ok: false, category: 'transient', reasonCode: REASON_CODES.TRANSIENT_API_ERROR };
      }

      return {
        ok: false,
        category: 'unavailable',
        reasonCode: REASON_CODES.CONFLUENCE_SOURCE_UNAVAILABLE,
      };
    }
    return { ok: false, category: 'transient', reasonCode: REASON_CODES.TRANSIENT_API_ERROR };
  }

  function parsePageMetadata(raw) {
    if (!raw || typeof raw !== 'object') {
      return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
    }
    const id = String(raw.id || '');
    const title = typeof raw.title === 'string' ? raw.title : '';
    const status =
      typeof raw.status === 'string' && raw.status.trim() ? raw.status.trim() : 'current';
    const versionNumber = Number(raw.version?.number);
    const webui = typeof raw._links?.webui === 'string' ? raw._links.webui : null;

    if (!isValidIssueId(id) || !title || !Number.isInteger(versionNumber) || versionNumber < 1) {
      return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
    }

    const adfDoc = parseConfluenceAdfBody(raw);
    let adfAnalysis = null;
    if (adfDoc) {
      try {
        adfAnalysis = analyzeDescriptionStructure(adfDoc, {
          maxBytes: LIMITS.MAX_CONFLUENCE_ADF_BYTES || 4 * 1024 * 1024,
        });
      } catch (err) {
        return {
          ok: false,
          reasonCode: err?.code || REASON_CODES.FIELD_SIZE_EXCEEDED,
        };
      }
    }

    return {
      ok: true,
      page: {
        id,
        title,
        status,
        versionNumber,
        webui,
        adfDoc,
        adfAnalysis,
      },
    };
  }

  return {
    async loadSinglePageMetadata(pageId) {
      if (!isValidIssueId(String(pageId || ''))) {
        return { ok: false, reasonCode: REASON_CODES.INCOMPLETE_CONTEXT };
      }
      const resp = await fetchPageSafe(String(pageId), false);
      if (!resp.ok) {
        return { ok: false, reasonCode: resp.reasonCode };
      }
      return parsePageMetadata(resp.data);
    },

    async loadLinkedPages(
      currentPageIds = [],
      { previousPageIds = [], requestMemo = null, timeoutMsOverride = null } = {}
    ) {
      const reqTimeout =
        Number.isFinite(timeoutMsOverride) && timeoutMsOverride > 0
          ? timeoutMsOverride
          : timeoutMs;
      const uniqueCurrentIds = Array.from(
        new Set((currentPageIds || []).filter((id) => isValidIssueId(String(id))))
      ).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

      if (uniqueCurrentIds.length > LIMITS.MAX_CONFLUENCE_PAGES) {
        return {
          ok: false,
          reasonCode: REASON_CODES.CONFLUENCE_LIMIT_EXCEEDED,
        };
      }

      const currentIdSet = new Set(uniqueCurrentIds);
      const missingOldIds = Array.from(
        new Set(
          (previousPageIds || []).filter(
            (id) => isValidIssueId(String(id)) && !currentIdSet.has(String(id))
          )
        )
      );

      if (uniqueCurrentIds.length === 0 && missingOldIds.length === 0) {
        return {
          ok: true,
          pages: [],
          verifiedRemovedConfluenceIds: [],
          didNetworkFetch: false,
        };
      }

      let didNetworkFetch = false;
      const pageResults = await mapWithConcurrency(uniqueCurrentIds, concurrency, async (pageId) => {
        if (requestMemo?.confluencePages instanceof Map && requestMemo.confluencePages.has(pageId)) {
          const entry = requestMemo.confluencePages.get(pageId);
          if (entry && typeof entry === 'object' && 'promise' in entry) {
            if (!entry.settled) didNetworkFetch = true;
            return entry.promise;
          }
          return entry;
        }
        didNetworkFetch = true;
        const memoRecord = { settled: false, promise: null };
        const pending = (async () => {
          const resp = await fetchPageSafe(pageId, true, reqTimeout);
          if (!resp.ok) return { ok: false, reasonCode: resp.reasonCode };
          const parsed = parsePageMetadata(resp.data);
          if (!parsed.ok) return parsed;
          const doc = parsed.page.adfDoc;
          if (String(parsed.page.id) !== String(pageId) || doc?.type !== 'doc' ||
              doc.version !== 1 || !Array.isArray(doc.content)) {
            return {ok:false,reasonCode:REASON_CODES.INCOMPLETE_CONTEXT};
          }
          return parsed;
        })().finally(() => {
          memoRecord.settled = true;
        });
        memoRecord.promise = pending;
        if (requestMemo?.confluencePages instanceof Map) {
          requestMemo.confluencePages.set(pageId, memoRecord);
        }
        return pending;
      });

      for (const res of pageResults) {
        if (!res.ok) {
          return { ok: false, reasonCode: res.reasonCode };
        }
      }

      const verifiedRemovedConfluenceIds = [];
      if (missingOldIds.length > 0) {
        didNetworkFetch = true;
        const probes = await mapWithConcurrency(missingOldIds, concurrency, async (oldId) => {
          const probe = await fetchPageSafe(oldId, false, reqTimeout);
          return { oldId, probe };
        });

        for (const { oldId, probe } of probes) {
          if (probe.ok) {
            verifiedRemovedConfluenceIds.push(oldId);
          } else if (probe.category === 'transient') {
            return { ok: false, reasonCode: REASON_CODES.TRANSIENT_API_ERROR };
          }
        }
      }

      return {
        ok: true,
        pages: pageResults.map((r) => r.page),
        verifiedRemovedConfluenceIds,
        didNetworkFetch,
      };
    },
  };
}
