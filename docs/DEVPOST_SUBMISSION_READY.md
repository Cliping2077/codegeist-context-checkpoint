# Context Checkpoint

What if the spec changes during approval? Context Checkpoint rejects stale confirmations, shows Jira and Confluence changes and checks shared requirements at handoff.

## Inspiration

[Try the two-reviewer replay](https://cliping2077.github.io/codegeist-context-checkpoint/walk/#step-6). Alice is up to date. Bob's review is still open. Select Next to see why the same receipt now passes. The ten steps replay recorded handler results with synthetic accounts, data and storage.

A reviewer sees a change, opens a confirmation and clicks approve. In those few seconds, someone edits the requirement again. Which version did the reviewer just accept?

We reproduced that race in Jira Cloud. Context Checkpoint refused the old confirmation and kept the previous team baseline. The first 40 seconds of our demo show the rejection and the recovery.

A coding agent can also lose context without a single edit to its Jira issue. A linked Confluence page can change or a blocker can reopen. Checking the issue timestamp alone misses both.

## What it does

Context Checkpoint captures a baseline for an issue, its tracked relationships and linked specifications. A fresh comparison explains what changed and which evidence is missing. Engineers can inspect differences, copy a recovery brief and decide whether to accept the new scope.

The Jira panel supports an individual draft or a shared handoff. A project view helps reviewers find jobs that need attention. From Confluence, opening the byline checks which linked work is visible to the current user. A configured Jira workflow validator can block a transition until the shared baselines are resolved.

## How it works

The app runs on Forge. It normalizes tracked fields and Atlassian Document Format sections and constructs SHA-256 Merkle trees. Forge KVS stores digests and metadata. Live excerpts are fetched under current permissions. Change events are hints. The decisive check reads current evidence. Missing access, missing content or a pending edit to a tracked requirement requires review.

Creating a team baseline requires Browse Projects and Edit Issues. Replacing or deleting it also requires its creator or a project administrator. Shared replacements happen in the Jira panel after review. Confirmations are checked against the baseline version, and replacement also checks the reviewed live root. Related shared records and the workflow directory are committed together.

## Best app with Atlassian MCP

A Forge MCP server exposes five tools. An agent can capture an initial baseline, check for drift, list project checkpoints, generate a handoff receipt and compare that receipt to a live stored baseline. The native skill and Context Sentinel explain how to handle changes. An external client needs the app-specific Forge endpoint and a site administrator to enable the chosen tools. A check reports on one slot. Receipt verification also looks for other shared checkpoints that need review. Only the configured Jira validator can block a transition.

An offline CLI checks an unsigned receipt for structural consistency, age and issue binding. It cannot authenticate its author. Use live verification when reviewing the handoff.

## What we learned

A fresh check on one slot can coexist with a stale handoff elsewhere on the same issue. We separated the tool’s answer about its own slot from the workflow decision. This lets an agent explain a change without letting it approve work on behalf of the team.

## What we tested and what remains

Run `node examples/handoff.mjs` with Node 24 to reproduce the ten steps locally. The stored and live inputs are simulated. The MCP handlers and workflow validator are the actual app code.

On Jira Cloud the rejection preserved the team’s original capture time. Reviewing the latest edit and confirming again produced a new baseline that matched on recheck.

The film was recorded at 96 tests. The current release passes 98, including two checks of client setup instructions. On 36 frozen synthetic scenarios, the three-way classification matched all 36 expected results, including the 12 where evidence was insufficient. This measures behavior on those fixtures. It does not estimate customer outcomes.

Checks compare captured and current states, so a change reverted before inspection can be missed. Older captures with linked dependencies may require review after direction-aware hashing. The film opens on our Jira development installation. The video labels earlier issue panel and workflow footage. It shows the actual MCP handlers tested locally with simulated Jira and Confluence responses. The demo uses synthetic narration.

[Source and setup](https://github.com/Cliping2077/codegeist-context-checkpoint) · [Reproduce the review](https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/docs/INSTALL.md)

AI tools assisted with development, test design, review and the demonstration.

## Testing instructions

1. Install via the production link on a Jira Cloud test site. Include Confluence on the same site for linked page checks. Use a test issue you can view and edit. Create one if needed.
2. Open Context Checkpoint from the work item. Try the synthetic tour first. Exit the sample before testing live data.
3. Capture the shared `coding-agent` slot. Edit and save the summary. Select Re-check, then Replace checkpoint. Before confirming, save a second summary edit in a separate Jira window. Select Confirm replace in the original prompt. Expect rejection. If the prompt already refreshed, repeat side by side. Re-check, review and replace to return to Unchanged.
4. Optional Confluence test. Link a readable same-site page in the description. Save, review and replace the checkpoint, then publish a page edit. Re-check from Jira. Resolve this change before the MCP test.
5. External MCP is optional and off by default per installation. An admin opens Atlassian Administration > Apps > Sites > your site > Connected apps > Context Checkpoint > Details > Tools. Enable check-context-checkpoint, get-handoff-receipt and verify-handoff-receipt. Connect a remote HTTP MCP client to https://mcp.atlassian.com/forge/66607ee2-c51e-4fe6-8624-8173eb44f9ef and finish OAuth for that site. Use the same issueKey and slot coding-agent for all three calls. Check for UNCHANGED. Get the receipt and pass the full prVerificationReceiptMarkdown value as receiptMarkdown to the verifier. Expect LIVE_BASELINE_MATCHED. Edit the summary and verify that same receipt again. Expect STALE_AGAINST_LIVE_GRAPH. Restore the original tool settings. For a local simulation, run node examples/handoff.mjs with Node 24.
6. Add Context Checkpoint Drift Gate to a test workflow transition and publish. With a changed team baseline, try the transition. Review and replace each affected slot as its authorized owner, then retry.

[Installation and configuration](https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/docs/INSTALL.md) · [Source](https://github.com/Cliping2077/codegeist-context-checkpoint) · [Jira Cloud demonstration, 2m16s](https://youtu.be/4NQLQNiOCpY)
