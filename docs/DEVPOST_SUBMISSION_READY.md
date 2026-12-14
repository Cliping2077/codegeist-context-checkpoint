# Devpost Submission Copy (`docs/DEVPOST_SUBMISSION_READY.md`)

> **IMPORTANT BEFORE SUBMITTING**: Replace every `[FILL AFTER LIVE DEPLOY]` placeholder with real verified links/results. If Rovo Studio MCP (`T16`) is not verified live on your test site before submission, remove `rovo:mcp` from the bonus category selection on Devpost and omit the bracketed MCP sentence below.

---

- **Project Title**: Context Checkpoint
- **Tagline**: Know when your coding agent is working from stale Jira context.
- **Primary Category**: Apps for Software Teams
- **Bonus Category**: Best App with Atlassian MCP *(select ONLY after live Rovo Studio `T16` check passes)*

---

## Inspiration
Handing a Jira work item off to a coding agent (or starting deep implementation yourself) begins with rich context—acceptance criteria in the description and blocking upstream tasks marked `Done`. Half an hour later, a product manager tightens an edge case in the description, or an upstream schema issue is reopened. Neither the developer nor the coding agent gets a deterministic answer to a simple question before opening a pull request: *"Does the Jira context I started with still hold?"*

Existing timestamp checks (`issue.updated`) are noisy when teammates add labels or comments, and completely blind when a *linked blocking issue* reopens or loses permissions. We built **Context Checkpoint** to replace model guesswork with deterministic, permission-safe evidence.

## What it does
**Context Checkpoint** is an Atlassian Forge app for Jira Cloud [and Rovo MCP]:
- **Personal Handoff Baseline**: From a native-themed Jira Issue Panel, a developer captures a personal SHA-256 fingerprint snapshot of the task's `summary`, `description` (including Atlassian Document Format structure and links), and up to 10 direct `blocks / is blocked by` dependencies (`summary`, `description`, `status`). Raw historical text is never stored.
- **Deterministic Re-check (`Unchanged` / `Review required` / `Cannot verify`)**: At any point before committing or merging, the user clicks **Re-check** (or an authorized agent invokes the read-only `check-context-checkpoint` tool via `rovo:mcp`). Noisy edits like `assignee`, `labels`, comments, or `Relates` links are ignored, while in-scope changes pinpoint the exact drifted field or dependency.
- **Fail-Closed Permission Safety**: Every Jira read runs strictly as the current caller (`asUser()`). If a previously captured dependency becomes inaccessible (`403`/`404`), transient errors occur, or a mid-read modification is detected, Context Checkpoint never reports a false green `Unchanged` and never leaks restricted issue keys, counts, or summaries.

## How we built it
- **Platform & Runtime**: Atlassian Forge (`nodejs24.x`), zero external egress, zero paid LLM calls.
- **Modules**: `jira:issuePanel` (Custom UI with React + `@forge/bridge` `view.theme.enable()` synced to light/dark Atlassian Design Tokens under strict default CSP), `@forge/resolver`, `@forge/kvs` (`storage:app`), `@forge/api` (`read:jira-work` via `api.asUser().requestJira`), and `rovo:mcp` + `action` (`actionVerb: GET`) exposing `check-context-checkpoint`.
- **Verification Engine**: Canonical JSON normalizer (Unicode NFC, LF line endings, lexicographically sorted keys) + SHA-256 hashing, cryptographic owner-isolated KVS keys (`cp:v1:<sha256>`), bounded concurrency (`<= 3`), missing-link permission probing, and pre/post anchor TOCTOU re-read guards.

## Evaluation & Verification
Across a pre-labeled 24-scenario synthetic benchmark (`8 UNCHANGED`, `8 REVIEW_REQUIRED`, `8 CANNOT_VERIFY`), Context Checkpoint achieved `24/24` exact 3-state classification (`0` false positives on out-of-scope metadata edits, `0` false negatives on linked blocker reopenings, and `8/8` fail-closed `CANNOT_VERIFY` handling), compared against `72.7%` precision / `50.0%` recall for an `issue.updated` timestamp baseline on the same synthetic set. Live E2E installation and permission isolation were verified on Jira Cloud `[FILL AFTER LIVE DEPLOY: summarize actual live test results]`.

## Challenges we ran into
- **Distinguishing Unlinked Issues from Revoked Permissions**: Jira hides `issuelinks` when a user loses browse permission on the target issue. Assuming a missing link was deleted would misclassify permission loss and risk leaking restricted relationships. We solved this by probing missing baseline IDs via `asUser()`: confirmed `200 OK` reads report `REVIEW_REQUIRED`, while `403`/`404` responses fail closed to `CANNOT_VERIFY` with uniform redaction.
- **Preventing Silent Baseline Overwrites & Mid-Read Races**: We enforced explicit replacement confirmation in both the UI and backend service, added a 30-day read-time TTL, and implemented pre/post anchor signature verification to catch concurrent updates during multi-issue fetches.

## Testing Instructions for Judges
1. Install Link: `[FILL AFTER LIVE DEPLOY]`
2. Required Product & Scopes: Jira Cloud (`read:jira-work`, `storage:app`).
3. Walkthrough: Open any Jira issue with a `Blocks` link -> open **Context Checkpoint** panel -> click **Capture checkpoint** (`Unchanged`) -> edit the issue description or reopen its linked blocker -> click **Re-check** (`Review required`) -> test **Replace checkpoint** and **Delete**.
4. Demo Video: `[FILL AFTER LIVE DEPLOY: Public YouTube URL < 5:00]`
