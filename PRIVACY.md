# Privacy Policy — Context Checkpoint for Jira, Confluence, Rovo & MCP

**Last Updated:** December 19, 2026

**App Name:** Context Checkpoint

**Platform:** Atlassian Forge (`Runs on Atlassian` Eligible — Zero External Egress)

## 1. Overview
Context Checkpoint is a serverless verification app built exclusively on **Atlassian Forge**. It computes deterministic SHA-256 fingerprints and Merkle proofs over connected Jira work items and linked Confluence pages so software teams and AI coding agents can detect specification or dependency drift before code is merged or Jira issues are transitioned.

## 2. Data Residency & Zero External Egress
- **100% Hosted on Atlassian Infrastructure:** Context Checkpoint executes entirely inside Atlassian's managed Forge Node.js (`nodejs24.x`) runtime and stores baselines exclusively inside Atlassian Forge Key-Value Storage (`storage:app` via `@forge/kvs`).
- **Forge network access.** The app declares no external fetch or remote server permissions. An administrator can enable tools for an external MCP client. Authorized clients can receive issue keys, change details and live excerpts. Review client data handling before enabling tools. Share copied reports and receipts only with authorized recipients.

## 3. What We Store (Zero-Plaintext Design)
Context Checkpoint is engineered so **zero confidential ticket prose, raw issue summaries, raw descriptions, raw Confluence page text, or plaintext user `accountId` strings** are written to persistent storage:
- **KVS Keys:** One-way SHA-256 digests derived from canonical site UUIDs, work-item/page numeric IDs, slot names, and (for personal draft slots) salted user `accountId` digests (`cp:v1:*`, `cp:v2:*`, `cpt:v3:*`, `cps:v2:*`, `cpp:v2:*`, `cpc:v2:*`, `cpsi3:*`, `cppi3:*`, `cpci3:*`, `cpsi:v3:*`, `cppi:v3:*`, `cpci:v3:*`, `cppulse:v1:*`).
- **Stored Values:** Slot names, scope and index metadata, owner digests, numeric work-item/page identifiers (`anchorId`, `pageId`), Confluence numeric version counters, workflow status category tokens (`new` / `indeterminate` / `done`), ISO-8601 capture/event timestamps, structural Atlassian Document Format (ADF) section/facet SHA-256 digests, and a bounded 15-event audit history with timestamps, event types, status codes, change counts and short digests. Keep confidential content out of slot names.

## 4. Permissions & Zero Privilege Escalation
- All Jira (`read:jira-work`) and Confluence (`read:page:confluence`) API requests execute strictly on behalf of the active authenticated user via `api.asUser()`. The read-only `read:confluence-content.summary` scope is used solely to subscribe the Forge `avi:confluence:updated:page` trigger for zero-plaintext mutation timestamp pulses.
- Context Checkpoint **never** invokes `api.asApp()` to bypass Jira issue security levels, project permissions, or Confluence space restrictions.
- When a colleague views a team-shared checkpoint on Confluence or in the Project Drift Radar without permission to read a linked Jira work item or restricted Confluence page, verification fails closed (`CANNOT_VERIFY`) and redacts all restricted titles and identifiers.

## 5. Data Retention & User Deletion Controls
- **Freshness.** After 30 days a checkpoint requires review (`EXPIRED_BASELINE`). Expiry is a verification rule. It does not delete the stored record.
- **Deletion.** Use **Delete** in the Jira issue panel for your own draft. A shared checkpoint can be deleted by its creator or a project administrator with Browse Projects and Edit Issues. Uninstalling the app is subject to Atlassian’s Forge data lifecycle policies.

## 6. Contact & Public Repository
For privacy, security, or support inquiries regarding Context Checkpoint, please open an issue at:
- **Repository & Issue Tracker:** https://github.com/Cliping2077/codegeist-context-checkpoint/issues
- **Privacy Policy URL:** https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/PRIVACY.md
