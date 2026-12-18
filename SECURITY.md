# Security Policy & Zero-Trust Architecture

**Context Checkpoint** is engineered for enterprise Atlassian Cloud sites with zero external network egress (`Runs on Atlassian` eligible).

## Core Security Guarantees

1. **Strict Caller-Scoped Access (`api.asUser()`)**
   - Every Jira and Confluence REST API request executes exclusively under the active caller's permissions via `api.asUser()`.
   - Zero `api.asApp()` calls and zero offline user impersonation (`api.asUser(accountId)`), enforced automatically by static red-team audit tests (`tests/security.redteam.test.mjs`).
   - Background `avi:jira:updated:issue` and `avi:confluence:updated:page` Forge event triggers perform zero product REST calls—they record only monotonic SHA-256 keyed numeric timestamps in Forge KVS, while actual content evaluation always runs live under `api.asUser()`.
2. **Least-Privilege Read-Only Product Scopes**
   - `read:jira-work` · `read:page:confluence` · `read:confluence-content.summary` · `storage:app`
   - Zero write scopes to Jira issues or Confluence pages; even the native `jira:workflowValidator` transition gate requires zero write permissions.
3. **Zero Stored Confidential Prose & Hybrid Team/Personal Isolation**
   - Forge KVS stores digests, slot names, scope and index metadata, numeric entity IDs, version numbers, timestamps and bounded audit data. Keep sensitive text out of slot names.
   - Personal draft slots (`default`, `personal-*`) are cryptographically isolated per `(installScope, accountId)`, while team workflow slots (`coding-agent`, `pre-pr`, `qa-handoff`) share zero-plaintext SHA-256 baselines across engineers, PMs, and workflow gates—always re-verified live under the viewing or transitioning user's `api.asUser()` permissions.
   - Zero ticket summaries, descriptions, Confluence page prose, or raw `accountId` values are ever persisted.
4. **Fail-Closed Verification (`CANNOT_VERIFY`)**
   - If a previously captured Jira issue, dependency, parent/subtask, remote link endpoint, or Confluence page returns `401` / `403` / `404` / `429` / `5xx` or exceeds scope limits, Context Checkpoint deterministically returns `CANNOT_VERIFY` without leaking hidden titles or identifiers, and blocks transitions via `jira:workflowValidator`.
5. **Strict Forge CSP & Zero External Egress**
   - All 3 Custom UI bundles (`issue-panel`, `project-radar`, `confluence-byline`) pass strict CSP checks with zero inline `style=` attributes, zero inline `<script>` tags, and zero `dangerouslySetInnerHTML` sinks.
   - Forge functions do not make outbound requests to third-party servers. External MCP clients authorized by the site and user can receive tool results, including live excerpts.

## Reporting a Vulnerability

Please open a private security advisory on GitHub (`Cliping2077/codegeist-context-checkpoint/security/advisories`).
