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

## Two readers, one checkpoint

We used two test accounts on one Jira Cloud site. In the same shared slot, the first account captured a checkpoint at 03:01:37 UTC. Its MCP check later matched. Jira Permission Helper confirmed that the second account could browse the project and edit the issue, without project administration. That account had been granted Jira access only.

| Check | Observed in the second account |
| --- | --- |
| Open the same team slot in Jira | The slot was present. Its status was **Cannot verify**. The panel did not display the test specification’s title. |
| Attempt replacement on version 3.4.0 | The app stopped the replacement. Reloading restored the original capture time. The message did not identify which server check stopped it. |
| Reopen on version 3.5.0 and select **Re-check** | The same capture time stayed visible. The panel suggested checking access. Replace and Delete were absent while the review lacked complete evidence. |

The second account test used the Jira panel. It did not repeat OAuth, change a workflow or attempt deletion. The two accounts differ in both ownership and access. We isolate the ownership rule in the [separate edit-permission test](../tests/v10.multiplayer-ast-and-doc-parity.test.mjs).

To repeat, capture a shared slot on a test issue with a readable Confluence link. Then open it as an editor who can read the issue but cannot read that page. Compare the status and the UTC time on the lock. This test uses synthetic work on an actual site.

## What a match leaves open

The match applies at read time. It cannot authorize a Jira transition. A later edit can invalidate it. On a disposable issue, change the summary and verify the **same** receipt without recapturing. Expect `STALE_AGAINST_LIVE_GRAPH`. The hosted run above stopped before any edits. The [separate stdio suite](../examples/stdio/) exercises a page change, an unauthorized reader and a 403 with simulated data.
