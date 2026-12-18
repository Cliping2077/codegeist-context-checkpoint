# Security Architecture & Atlassian Marketplace Scope Justifications

**Current release.** Shared capture needs Browse Projects and Edit Issues. Replacing or deleting a shared baseline also requires its creator or a project administrator in the issue panel. Older captures with dependencies may need review after direction-aware hashing. The byline checks access when expanded. A check covers one slot. Receipt verification also checks for other shared checkpoints that need review. The configured Jira validator decides whether the transition passes this gate. Offline checks validate unsigned receipt structure and freshness. Use live MCP verification to compare against a stored baseline. Changes reverted before a recheck may go undetected.


This dossier documents Context Checkpoint's zero-trust security controls and provides ready-to-submit **Atlassian Marketplace Privacy & Security scope justifications** for all 4 declared scopes (each exceeding Atlassian's 250-character minimum requirement).

---

## 1. Runs on Atlassian Compliance Matrix

| Control | Implementation in Context Checkpoint |
|---|---|
| **External Egress** | The Forge manifest declares no external network access. Authorized third-party MCP clients can receive tool results such as live excerpts. |
| **Runtime LLM Calls** | **None.** Zero Forge LLMs billing and zero third-party AI API calls at runtime. |
| **Privilege Model** | **100% `api.asUser()` for all REST reads.** Zero `api.asApp()` calls and zero offline user impersonation (`allowImpersonation` is never requested). |
| **Write Scopes** | **None.** Read-only access to Jira (`read:jira-work`) and Confluence (`read:page:confluence`, `read:confluence-content.summary`); never mutates customer tickets or pages. |
| **Data at Rest (`@forge/kvs`)** | Records include slot names, scope and index metadata, owner digests, entity IDs, version counters, timestamps, SHA-256 hashes and up to 15 audit events. No issue summaries, descriptions or page text are stored in KVS. |

---

## 2. Official Atlassian Marketplace Scope Justifications

Use the exact justifications below in the **Atlassian Marketplace -> Privacy & Security -> Scope Justifications** form (each is 350–550 characters, cleanly within Atlassian's 250–5,000 character requirement):

### `read:jira-work`
> Context Checkpoint uses `read:jira-work` exclusively via `api.asUser()` (respecting the signed-in user's exact Jira project and issue-level security permissions) to read the active Jira work item's summary, Atlassian Document Format (ADF) description structure, parent work item, direct subtasks, direct `Blocks` issue links, remote links, and active project work items for the Context Drift Radar, plus `avi:jira:updated:issue` trigger subscription. The app computes canonical SHA-256 fingerprints in memory to detect drift and never modifies Jira data or stores plaintext prose.

### `read:page:confluence`
> Context Checkpoint uses `read:page:confluence` exclusively via `api.asUser()` when a Jira work item links to Confluence specification or architecture pages (via Jira Remote Links, Confluence TinyLinks, or embedded ADF Smart Links). Under the active user's Confluence permissions, the app reads the linked Confluence page's title, status, version number, and ADF body structure to compute structural SHA-256 section fingerprints and pinpoint which specification sections changed between baseline capture and verification, without storing raw Confluence page content.

### `read:confluence-content.summary`
> Context Checkpoint requires the read-only `read:confluence-content.summary` scope solely to register its native Forge `avi:confluence:updated:page` product event trigger in `manifest.yml`. When a Confluence specification page is updated, the trigger records only a monotonic numeric version counter and ISO-8601 timestamp under a one-way SHA-256 key (`cppulse:v1:<sha256>`) in Forge KVS—performing zero `asApp()` REST calls and storing zero page titles, excerpts, or plaintext content—so open Jira and Confluence panels can surface instant live-sync indicators under `api.asUser()`.

### `storage:app`
> Context Checkpoint uses `storage:app` (`@forge/kvs`) to store cryptographic SHA-256 baseline records (`cp:v1:*` and `cp:v2:*` for owner-isolated personal drafts, and `cpt:v3:*` for team-shared work-item slots) and sharded numeric site-scoped reverse indexes (`cpsi3:*`, `cppi3:*`, `cpci3:*`, with legacy `cpsi:v3:*`, `cppi:v3:*`, `cpci:v3:*` read compatibility) for Jira Workflow Validators, Confluence Blast-Radius Bylines, and the Project Context Drift Radar. Records include hashes, slot and index metadata, entity IDs, version counters, timestamps and up to 15 audit events. KVS does not store summaries, descriptions or raw account IDs.
