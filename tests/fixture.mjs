// Synthetic work items and in-memory storage for contract tests and the public replay.
import { encodeConfluenceTinyLink } from '../src/core/adfAnalyzer.mjs';
import { createCheckpointStore } from '../src/server/checkpointStore.mjs';
import { createJiraAdapter } from '../src/server/jiraAdapter.mjs';
import { createConfluenceAdapter } from '../src/server/confluenceAdapter.mjs';
import { createCheckpointService } from '../src/server/service.mjs';
import { createMcpSuite } from '../src/server/mcp.mjs';

export function createMultiplayerWorld(permissionFor=async()=>({edit:true})) {
  const mem = new Map();
  const kvs = {
    async get(k) {
      return mem.has(k) ? structuredClone(mem.get(k)) : undefined;
    },
    async set(k, v) {
      mem.set(k, structuredClone(v));
    },
    async delete(k) {
      mem.delete(k);
    },
  };

  let activeActor = 'acct-alice';
  const restrictedForEve = new Set(['20002', '20001']);
  let remoteLinkHttpStatus = 200;
  let issueFetchCount = 0;
  let remoteLinkFetchCount = 0;

  const issues = new Map([
    [
      '20001',
      {
        id: '20001',
        key: 'CHK-1',
        fields: {
          summary: 'Provision signed S3 invoice export bucket',
          description: 'KMS bucket ready',
          status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
          issuelinks: [],
        },
      },
    ],
    [
      '20002',
      {
        id: '20002',
        key: 'CHK-2',
        fields: {
          summary: 'Implement async CSV invoice export worker',
          description: {
            type: 'doc',
            version: 1,
            content: [
              {
                type: 'heading',
                attrs: { level: 2 },
                content: [{ type: 'text', text: 'Acceptance Criteria' }],
              },
              {
                type: 'paragraph',
                content: [{ type: 'text', text: 'Export UTF-8 CSV up to 10,000 rows.' }],
              },
            ],
          },
          status: { id: '3', name: 'In Progress', statusCategory: { key: 'indeterminate' } },
          issuelinks: [
            {
              id: 'lnk-1',
              type: { id: '10000', name: 'Blocks', inward: 'is blocked by', outward: 'blocks' },
              inwardIssue: { id: '20001', key: 'CHK-1' },
            },
          ],
          subtasks: [],
        },
      },
    ],
    [
      '20009',
      {
        id: '20009',
        key: 'CHK-9',
        fields: {
          summary: 'Standalone zero-dependency cleanup task',
          description: 'Simple standalone issue',
          status: { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
          issuelinks: [],
          subtasks: [],
        },
      },
    ],
  ]);

  const confPages = new Map([
    [
      '4227350',
      {
        id: '4227350',
        title: 'Invoice Export Architecture PRD',
        status: 'current',
        version: { number: 3 },
        _links: { webui: '/spaces/CHK/pages/4227350' },
        body: {
          atlas_doc_format: {
            value: JSON.stringify({
              type: 'doc',
              version: 1,
              content: [
                {
                  type: 'layoutSection',
                  content: [
                    {
                      type: 'layoutColumn',
                      attrs: { width: 50 },
                      content: [
                        {
                          type: 'heading',
                          attrs: { level: 2 },
                          content: [{ type: 'text', text: 'Webhook Retry SLA' }],
                        },
                        {
                          type: 'paragraph',
                          content: [{ type: 'text', text: '3 retries with 5s backoff.' }],
                        },
                      ],
                    },
                  ],
                },
              ],
            }),
          },
        },
      },
    ],
  ]);

  const remoteLinksByIssue = new Map([
    [
      '20002',
      [
        {
          id: 501,
          object: {
            url: `https://one-atlas-xgel.atlassian.net/wiki/x/${encodeConfluenceTinyLink('4227350')}`,
          },
        },
      ],
    ],
    ['20009', []],
  ]);

  const confluenceAdapter = createConfluenceAdapter({
    requestPageAsUser: async (pageId) => {
      const pg = confPages.get(String(pageId));
      if (!pg) return { status: 404, async json() { return {}; } };
      return { status: 200, async json() { return structuredClone(pg); } };
    },
    retryDelayMs: 1,
  });

  const jiraAdapter = createJiraAdapter({
    requestIssueAsUser: async (idOrKey) => {
      issueFetchCount += 1;
      const found =
        issues.get(String(idOrKey)) ||
        Array.from(issues.values()).find((it) => it.key === String(idOrKey).toUpperCase());
      if (!found) return { status: 404, async json() { return {}; } };
      if (activeActor === 'acct-eve' && restrictedForEve.has(found.id)) {
        return { status: 403, async json() { return {}; } };
      }
      return { status: 200, async json() { return structuredClone(found); } };
    },
    requestRemoteLinksAsUser: async (issueId) => {
      remoteLinkFetchCount += 1;
      if (remoteLinkHttpStatus !== 200) {
        return { status: remoteLinkHttpStatus, async json() { return {}; } };
      }
      return {
        status: 200,
        async json() {
          return structuredClone(remoteLinksByIssue.get(String(issueId)) || []);
        },
      };
    },
    confluenceAdapter,
    retryDelayMs: 1,
  });

  const store = createCheckpointStore({ kvsClient: kvs });
  const service = createCheckpointService({ permissionFor, store, jiraAdapter });
  const mcp = createMcpSuite(service);
  const siteId = '2147133a-2dd9-4136-9f2b-28488fce0a4c';
  const principal = (acct) => ({ accountId: acct, installScope: siteId });
  const mcpCtx = (acct) => ({
    accountId: acct,
    cloudId: siteId,
    installContext: `ari:cloud:jira::site/${siteId}`,
  });

  return {
    mem, kvs, store,
    issues,
    confPages,
    service,
    mcp,
    principal,
    mcpCtx,
    setActor(acct) {
      activeActor = acct;
    },
    setRemoteLinkStatus(code) {
      remoteLinkHttpStatus = code;
    },
    resetCounters() {
      issueFetchCount = 0;
      remoteLinkFetchCount = 0;
    },
    getCounters() {
      return { issueFetchCount, remoteLinkFetchCount };
    },
  };
}
