# Install Context Checkpoint and reproduce a stale confirmation

Use the production installation link supplied in the Codegeist judge access field. A site administrator selects a Jira Cloud test site and reviews the requested permissions. Include Confluence on the same site for linked page checks. The Jira-only exercise below needs one editable issue without links. No AI subscription, API key or Rovo setup is needed for that exercise.

## First minute

1. Create a test issue if the site is empty. Give it a simple summary, such as “Allow 3 reviewers”.
2. Open **Context Checkpoint** in the issue's apps. If prompted, authorize access. Open **30s interactive tour** or **Interactive tour** to see a sample baseline, a changed page and an inaccessible page. The tour is synthetic and uses a separate receipt format.
3. Exit the tour. Select **coding-agent** and **Capture checkpoint**. Creating a shared baseline needs Browse Projects and Edit Issues. A personal draft in **default** is separate.

## Which version did the reviewer approve?

1. Open the same test issue in two windows side by side. Save “Allow 4 reviewers” in the second window.
2. In the first, select **Re-check** and look for **Review required**. Read the delta and select **Replace checkpoint**. Leave the confirmation open.
3. In the second, save “Allow 5 reviewers”. Return to the still-open prompt and select **Confirm replace**. If a refresh already dismissed the prompt, open a new review and make another edit.
4. The server should reject the old confirmation. Compare the timestamp with the previous capture. Re-check, review the current change and confirm a new replacement. A further check should show **Unchanged**.

The creator or a project administrator with the required issue permissions can replace or delete a team checkpoint in the issue panel. The service compares both the team capture and the reviewed content with fresh evidence. Jira and Confluence reads are sequential. Later changes and changes reverted before observation can be missed.

## Optional cross-product and workflow checks

- **Confluence**. Link a readable same-site Confluence page in the description. Save, capture the updated scope, then edit and publish the linked page. Re-check from Jira. The issue can remain untouched while the page version changes. Open the neutral Confluence byline to inspect the linked shared work visible to you. An inaccessible source must never be treated as unchanged.
- **Workflow**. As a Jira administrator, edit a test workflow. Select the transition to protect, add the **Context Checkpoint Drift Gate** validator and publish the workflow. Try the transition with one changed team baseline. Save pending requirement edits separately. Recheck and review all team slots before retrying. A personal draft cannot satisfy this validator. Remove the validator from your test workflow after the exercise if desired.
- **Project**. Open **Context Drift Radar** in the test project to find tracked work. Use the issue panel for team replacements.

## Optional Atlassian MCP and Rovo

For the Jira panel and the synthetic tour, skip this section. For the in-product agent use Context Sentinel in Rovo where available.

External MCP is off by default **for each installation**. A site or organization administrator opens **Atlassian Administration → Apps → Sites → your site → Connected apps → Context Checkpoint → Details → Tools**. Enable only the intended tools. Start with `check-context-checkpoint` for a read-only test. The capture tool can create a shared checkpoint and is optional if you capture in Jira. Review [Atlassian’s setup guidance](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/) before enabling external clients.

Connect a remote HTTP MCP client to `https://mcp.atlassian.com/forge/66607ee2-c51e-4fe6-8624-8173eb44f9ef`. If using a separately registered app, substitute its own app ID. Complete OAuth with the installed site and review the requested permissions. In Claude Code, use the following command and open `/mcp`.

```sh
claude mcp add --transport http context-checkpoint https://mcp.atlassian.com/forge/66607ee2-c51e-4fe6-8624-8173eb44f9ef
```

List the enabled tools. If the site is missing during consent, verify the selected site, app ID, production installation and Tools settings. If an invocation needs user consent, authorize the app from Jira and try the same read in Context Sentinel before retrying externally. For a linked specification, connect Confluence on the same site. If permission cannot be verified, stop and report the gap. Disable any test-only tools after the exercise.

1. On a different, untracked test issue, ask to capture `coding-agent` with `capture-context-checkpoint`. Provide the actual `issueKey` and `slot`. Check using `check-context-checkpoint`. A check of one slot leaves the workflow verdict `NOT_EVALUATED`.
2. Ask for `get-handoff-receipt`. Keep the returned Markdown intact. Call `verify-handoff-receipt` using the same issue key and slot and the returned `receiptMarkdown`.
3. Change the summary or publish the linked page and repeat with the old receipt. Review the difference in Jira. An agent cannot replace a team checkpoint. Use `list-project-checkpoints` with `projectKey` for a project sweep.
4. The offline CLI checks the structure, issue binding and age of an unsigned receipt. It cannot authenticate an author or establish current access. Compare against live evidence before deciding to proceed.

## Permissions

| Scope | Purpose |
|---|---|
| `read:jira-work` | Read the issue, linked work and project information under current permissions |
| `read:page:confluence` | Inspect linked page versions and content |
| `read:confluence-content.summary` | Receive Confluence update events as hints |
| `storage:app` | Store checkpoint digests, metadata and indexes in Forge KVS |

No Jira or Confluence content write permission is requested. Treat copied deltas as sensitive. They can contain excerpts visible to the copying user.

## Build a separate test installation

With Node 24 and the Forge CLI, run `npm ci`, `npm run build:ui`, `npm run lint:manifest`, `npm test` and `npm run benchmark`. To deploy a separate copy under your own account, use `forge register` to replace the app ID, then `forge deploy -e development` and `forge install -e development` for the intended test site and products.

[Limitations](LIMITATIONS.md) · [Evidence by segment](DEMO_VIDEO_SCRIPT.md) · [Test report](TEST_REPORT.md)
