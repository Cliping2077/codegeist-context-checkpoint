# Security Policy & Zero-Trust Architecture

**Context Checkpoint** is engineered for enterprise Atlassian Cloud sites with zero external network egress (`Runs on Atlassian` eligible).

## Core Security Guarantees

1. **Strict Caller-Scoped Access (`api.asUser()`)**
   - Every Jira and Confluence REST API request executes exclusively under the active caller's permissions via `api.asUser()`.
   - Zero `api.asApp()` calls and zero offline user impersonation (`api.asUser(accountId)`), enforced automatically by static red-team audit tests (`tests/security.redteam.test.mjs`).
2. **Least-Privilege Read-Only Product Scopes**
   - `read:jira-work` · `read:page:confluence` · `storage:app`
   - Zero write scopes to Jira issues or Confluence pages; even the native `jira:workflowValidator` transition gate requires zero write permissions.
3. **Zero Stored Confidential Prose**
   - Forge KVS stores only owner-hashed (`SHA-256(canonicalSiteUuid | accountId)`) numeric entity IDs, structural ADF section hashes, version numbers, and Merkle tree roots.
   - Zero ticket summaries, descriptions, Confluence page prose, or raw `accountId` values are persisted.
4. **Fail-Closed Verification (`CANNOT_VERIFY`)**
   - If a previously captured Jira issue, dependency, parent/subtask, or Confluence page returns `403` / `404` or exceeds scope limits, Context Checkpoint deterministically returns `CANNOT_VERIFY` without leaking hidden titles or identifiers, and blocks transitions via `jira:workflowValidator`.
5. **Strict Forge CSP & Zero External Egress**
   - All 3 Custom UI bundles (`issue-panel`, `project-radar`, `confluence-byline`) pass strict CSP checks with zero inline `style=` attributes, zero inline `<script>` tags, and zero `dangerouslySetInnerHTML` sinks.
   - Zero outbound `fetch` / `http` / `https` egress to third-party servers.

## Reporting a Vulnerability

Please open a private security advisory on GitHub (`Cliping2077/codegeist-context-checkpoint/security/advisories`).
