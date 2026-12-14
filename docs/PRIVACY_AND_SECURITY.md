# Security Architecture & Atlassian Marketplace Scope Justifications

This dossier documents Context Checkpoint's zero-trust security controls and provides ready-to-submit **Atlassian Marketplace Privacy & Security scope justifications** (each exceeding Atlassian's 250-character minimum requirement).

---

## 1. Runs on Atlassian Compliance Matrix

| Control | Implementation in Context Checkpoint |
|---|---|
| **External Egress** | **None.** `permissions.external` and `remotes` are completely absent from `manifest.yml`. |
| **Runtime LLM Calls** | **None.** Zero Forge LLMs billing and zero third-party AI API calls at runtime. |
| **Privilege Model** | **100% `api.asUser()`.** Zero `api.asApp()` calls and zero offline user impersonation (`allowImpersonation` is never requested). |
| **Write Scopes** | **None.** Read-only access to Jira (`read:jira-work`) and Confluence (`read:page:confluence`); never mutates customer tickets or pages. |
| **Data at Rest (`@forge/kvs`)** | **Zero plaintext.** Only SHA-256 digests, numeric IDs, numeric Confluence version numbers, timestamps, and bounded 15-event status codes are persisted. |

---

## 2. Official Atlassian Marketplace Scope Justifications

Use the exact justifications below in the **Atlassian Marketplace -> Privacy & Security -> Scope Justifications** form (each is 350–550 characters, cleanly within Atlassian's 250–5,000 character requirement):

### `read:jira-work`
> Context Checkpoint uses `read:jira-work` exclusively via `api.asUser()` (respecting the signed-in user's exact Jira project and issue-level security permissions) to read the active Jira work item's summary, Atlassian Document Format (ADF) description structure, parent work item, direct subtasks, direct `Blocks` issue links, remote links, and active project work items for the Context Drift Radar. The app computes canonical SHA-256 fingerprints in memory to detect specification or dependency drift and never modifies Jira data or stores plaintext issue prose.

### `read:page:confluence`
> Context Checkpoint uses `read:page:confluence` exclusively via `api.asUser()` when a Jira work item links to Confluence specification or architecture pages (via Jira Remote Links or embedded ADF Smart Links). Under the active user's Confluence permissions, the app reads the linked Confluence page's title, status, version number, and ADF body structure to compute structural SHA-256 section fingerprints and pinpoint which specification sections changed between baseline capture and verification, without storing raw Confluence page content.

### `storage:app`
> Context Checkpoint uses `storage:app` (`@forge/kvs`) to store per-user, per-issue cryptographic baseline records isolated by a salted SHA-256 owner digest (`installScope + accountId`). Stored records contain only SHA-256 content and section hashes, numeric Jira/Confluence entity IDs, Confluence version counters, capture timestamps, and a bounded 15-event verification status log. Zero plaintext issue summaries, descriptions, Confluence text, or raw user account IDs are ever persisted in app storage.
