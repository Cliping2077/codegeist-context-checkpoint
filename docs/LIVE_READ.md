# A live receipt check through Atlassian MCP

On 19 December 2026 at 08:15 UTC a standalone Node 24 client connected to our **production 3.4.0** installation using `@modelcontextprotocol/sdk` 1.32.3, Streamable HTTP and OAuth. The site contained a test Jira issue and a linked Confluence specification. This test ran after filming. The video shows a local replay.

**Result** — [the three client assertions passed](live-read.json). This is our own redacted observation from a single authorized user, without an independent attestation. It does not measure customer outcomes or prove author identity.

## Repeat on your own test site

Follow [the setup instructions](INSTALL.md). Use a test issue you can edit, capture a shared `coding-agent` checkpoint and resolve outstanding drift. The issue key on your site will differ. A site administrator must review the tool scope. The site used here showed one switch for all five tools. The consent dialog grouped read, write and search. We limited this client to the following three reads.

The endpoint was `https://mcp.atlassian.com/forge/66607ee2-c51e-4fe6-8624-8173eb44f9ef`. The SDK discovered five tools through `tools/list`. No capture, project sweep, issue edit or workflow transition was requested.

| Tool | Input | Observation |
| --- | --- | --- |
| `check-context-checkpoint` | Test issue key and `coding-agent` | The issue key and slot matched, `status` was `UNCHANGED` and `workflowGateVerdict` was `NOT_EVALUATED`. |
| `get-handoff-receipt` | Same issue and slot | Returned nonempty `prVerificationReceiptMarkdown`. |
| `verify-handoff-receipt` | Same issue and slot plus the complete Markdown as `receiptMarkdown` | `verdict` was `LIVE_BASELINE_MATCHED` and `verified` was `true`. |

In the [minimal client record](live-read.json), `same` checks the issue, slot and status, `workflowNotEvaluated` checks the workflow field and `matched` checks both verifier fields. The list contains only the three names selected by the client. We omit credentials, tenant identifiers, source content and the receipt itself. Restore the previous tool setting after testing.

## What a match leaves open

The match applies at read time. It cannot authorize a Jira transition. A later edit can invalidate it. On a disposable issue, change the summary and verify the **same** receipt without recapturing. Expect `STALE_AGAINST_LIVE_GRAPH`. The hosted run above stopped before any edits. The [separate stdio suite](../examples/stdio/) exercises a page change, an unauthorized reader and a 403 with simulated data.
