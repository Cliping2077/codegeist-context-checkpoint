# Privacy Policy — Context Checkpoint for Jira, Confluence, Rovo & MCP

**Last Updated:** December 14, 2026  
**App Name:** Context Checkpoint  
**Platform:** Atlassian Forge (`Runs on Atlassian` Eligible — Zero External Egress)

## 1. Overview
Context Checkpoint is a serverless verification app built exclusively on **Atlassian Forge**. It computes cryptographic SHA-256 fingerprints and Merkle proofs over connected Jira work items and linked Confluence pages so software engineers and AI coding agents can detect specification or dependency drift before code is merged or Jira issues are transitioned.

## 2. Data Residency & Zero External Egress
- **100% Hosted on Atlassian Infrastructure:** Context Checkpoint executes entirely inside Atlassian's managed Forge Node.js runtime and stores baselines exclusively inside Atlassian Forge Key-Value Storage (`@forge/kvs`).
- **Zero External Network Egress:** The app declares zero external `fetch`, `connect`, or remote server permissions in `manifest.yml`. Customer data never leaves Atlassian Cloud infrastructure and is never transmitted to third-party servers or external LLM providers.

## 3. What We Store (Zero-Plaintext Design)
Context Checkpoint is engineered so **zero confidential ticket prose, raw issue summaries, raw descriptions, raw Confluence page text, or plaintext user `accountId` strings** are written to persistent storage:
- **KVS Keys:** One-way SHA-256 digests (`cp:v1:<sha256>`, `cp:v2:<sha256>`, `cps:v2:<sha256>`, `cpp:v2:<sha256>`) derived from `(installScope, accountId, anchorId, slot)`.
- **Stored Values:** Numeric work-item/page identifiers (`anchorId`, `pageId`), Confluence numeric version counters, ISO-8601 capture timestamps, structural Atlassian Document Format (ADF) section/facet SHA-256 digests, and a bounded 15-event status audit ring buffer containing timestamps, event types (`CAPTURE`, `CHECK`, `REPLACE`, `WORKFLOW_GATE`), and deterministic status codes only.

## 4. Permissions & Zero Privilege Escalation
- All Jira (`read:jira-work`) and Confluence (`read:page:confluence`) API requests execute strictly on behalf of the active authenticated user via `api.asUser()`.
- Context Checkpoint **never** invokes `api.asApp()` to bypass Jira issue security levels, project permissions, or Confluence space restrictions.
- Checkpoints are cryptographically isolated per `(installScope, accountId)` via `ownerHash` verification on every read.

## 5. Data Retention & User Deletion Controls
- **Automatic Expiry:** Captured baselines enforce a 30-day freshness TTL (`EXPIRED_BASELINE`).
- **Immediate User Deletion:** Users can permanently delete any personal checkpoint slot at any time directly from the **Context Checkpoint** Jira Issue Panel (`Delete` button). Uninstalling the app removes its Forge app storage per Atlassian's standard Forge data lifecycle policies.

## 6. Contact & Public Repository
For privacy, security, or support inquiries regarding Context Checkpoint, please open an issue at:
- **Repository & Issue Tracker:** https://github.com/Cliping2077/codegeist-context-checkpoint/issues
- **Privacy Policy URL:** https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/PRIVACY.md
