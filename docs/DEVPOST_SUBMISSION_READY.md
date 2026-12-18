# Devpost Submission Copy (`docs/DEVPOST_SUBMISSION_READY.md`)

**Current release.** Shared capture needs Browse Projects and Edit Issues. Replacing or deleting a shared baseline also requires its creator or a project administrator in the issue panel. Older captures with dependencies may need review after direction-aware hashing. The byline checks access when expanded. Only the Jira validator evaluates the full set of team slots. A single-slot result leaves that decision open. Offline checks validate unsigned receipt structure and freshness. Use live MCP verification to compare against a stored baseline. Changes reverted before a recheck may go undetected.


- **Project Title**: Context Checkpoint
- **Tagline**: Zero-trust multiplayer SHA-256 Merkle drift guard across Jira, Confluence, Workflow Gates, Live Event Triggers, 5-tool Rovo MCP, and offline CI.
- **Public Demo Video URL (YouTube, 2m19s 1080p)**: `https://youtu.be/uN-Xsm7IQbI`
- **Public Code Repository URL**: `https://github.com/Cliping2077/codegeist-context-checkpoint`
- **Live Product Site URL**: `https://cliping2077.github.io/codegeist-context-checkpoint/`
- **Public Privacy Policy URL**: `https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/PRIVACY.md`
- **Security Policy URL**: `https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/SECURITY.md`
- **Primary Category**: Apps for Software Teams
- **Bonus Category**: Best App with Atlassian MCP (`rovo:mcp` 5-tool server + native `rovo:skill` + open-source `skills/context-checkpoint/SKILL.md` for Claude Code, Cursor & Codex)

---

## Inspiration
Software teams increasingly hand Jira work items off to AI coding agents (Claude Code, Cursor, Codex, Rovo Dev) backed by connected organizational context—acceptance criteria in Jira, parent epics, subtasks, upstream blocking tasks, and architecture PRDs in Confluence.

Mid-implementation, context mutates across the team: a PM updates a multi-column **Confluence Architecture PRD** (`v3 → v4`), edits **Acceptance Criteria** in Jira, or a database engineer reopens a `Done` blocker (`CHK-1`). Relying on `issue.updated` timestamps creates false alarms on harmless label/comment edits while staying **100% blind** when a linked blocker reopens or a linked Confluence specification updates. Asking an LLM *"is my context still fresh?"* invites hallucination and leaks confidential text into prompts or app storage. Teams and coding agents need **deterministic, multiplayer, zero-trust, permission-safe proof** that the connected context they started with still holds—enforced across IDEs, Jira workflows, Confluence pages, and CI pipelines.

### Why Context Checkpoint Is Architecturally Different
1. **Zero Runtime LLM Calls & Zero Stored Confidential Prose**: 100% deterministic SHA-256 ADF structural AST (including nested Confluence multi-column layouts, expand blocks, and `/wiki/x/...` TinyLinks) + Binary Merkle Tree (`ccp-receipt-v3`) stored as SHA-256 digests in Forge KVS—zero hallucination, zero external egress (`Runs on Atlassian` eligible).
2. **True Multiplayer Team Baselines + Strict `api.asUser()` Zero-Trust**: Team workflow slots (`coding-agent`, `pre-pr`, `qa-handoff`) are shared across engineers, Confluence PMs, tech leads, and PR reviewers—yet **every** check re-evaluates live Jira & Confluence permissions strictly under the active caller's `api.asUser()` (zero `asApp()` calls), failing closed (`CANNOT_VERIFY`) with full redaction on `403`. Personal draft slots (`default`) remain owner-isolated.
3. **Hard Physical Enforcement with Zero Write Scopes**: Native `jira:workflowValidator` physically blocks drifted Jira Cloud transitions in a single deduplicated graph read (while allowing forward inbound blocker completions `In Progress -> Done`), and `cli/verify-receipt.mjs` verifies issue-bound PR Merkle proofs **100% offline in CI** (zero Jira credentials in GitHub Actions / Bitbucket Pipelines).
4. **Zero-Click Real-Time Recovery Loop**: Native Forge `avi:jira:updated:issue` & `avi:confluence:updated:page` event pulses + tab-focus auto-sync flip open panels automatically, Confluence PMs see live **`1 Lock (1 Drift!)`** Blast-Radius alerts beneath the page title, and 1-roundtrip `recoveryDeltaBrief` + `driftedLiveContext` excerpts let coding agents self-heal without starting over.

## What it does
**Context Checkpoint** spans **8 native Atlassian Forge module surfaces** (`jira:issuePanel`, `jira:projectPage`, `jira:workflowValidator`, `confluence:contentBylineItem`, `trigger`, `rovo:mcp` with 5 `action`s, `rovo:skill`, and `rovo:agent`) plus an **Issue-Bound Offline Git/CI Merge Gate**:

1. **Jira Issue Cockpit (`jira:issuePanel`)**:
   - **Radial Integrity Ring, Timestamps, 30s Interactive Tour & In-Browser Merkle Tamper Test**: Lock up to 5 named baselines per work item (`coding-agent`, `pre-pr`, `qa-handoff` team slots + `default` personal slot). Includes an explicitly badged **30s Empty-Site Interactive Tour** (`1. Pin v3` -> `2. Spec v4 Drift` -> `3. 403 Fail-Closed`) and an **In-Browser FIPS 180-4 SHA-256 Tamper Simulator** inside `Proof & CI`.
   - **Nested ADF Section Diffing & Dynamic Curved Bezier Topology**: Pinpoints exact modified headings (even inside 2/3-column Confluence layouts and expand macros), renders an interactive 5-tier SVG graph, and provides one-click **`Copy Recovery Delta`**.
2. **Bidirectional Confluence Spec Lock Radar (`confluence:contentBylineItem` + `dynamicProperties`)**:
   - Live dynamic badge beneath any Confluence page title showing active teammate Jira locks (`Context Checkpoint · 1 Lock (1 Drift!)`) and affected downstream workflow gates.
3. **Project Context Drift Radar (`jira:projectPage`)**:
   - Project command center with Freshness Donut (`—` neutral state when untracked), search & filters, JQL active-issue discovery (`statusCategory != Done`), one-click batch team locking, deduplicated parallel sweeps, and Sprint Readiness Markdown export.
4. **Native Jira Workflow Transition Gate (`jira:workflowValidator`)**:
   - Blocks `company-managed` and `team-managed` transitions on `REVIEW_REQUIRED`, `CANNOT_VERIFY`, or `NO_CHECKPOINT` using **zero write scopes**.
5. **Zero-Trust Real-Time Event Trigger (`trigger`)**:
   - Subscribes to `avi:jira:updated:issue` and `avi:confluence:updated:page`, writing monotonic SHA-256 keyed numeric pulses in Forge KVS with zero `asApp()` calls and zero stored plaintext.
6. **5-Tool Self-Healing Atlassian MCP Server (`rovo:mcp`), Native Skill (`rovo:skill`), `Context Sentinel` (`rovo:agent`) & Offline CI Verifier (`cli/verify-receipt.mjs`)**:
   - Exposes `capture-context-checkpoint`, `check-context-checkpoint` (with 1-roundtrip `recoveryDeltaBrief` & `driftedLiveContext`), `list-project-checkpoints`, `get-handoff-receipt`, and `verify-handoff-receipt` via `https://mcp.atlassian.com/v2/mcp` (compliant with Atlassian's Jan 2027 `app.rovo` manifest schema).

## How we built it
- **Forge Native Runtime (`nodejs24.x`)**: `@forge/api` (`read:jira-work`, `read:page:confluence`, `read:confluence-content.summary`), `@forge/kvs` (`storage:app`), `@forge/resolver`, `@forge/bridge` (`view.theme.enable()`, strict default CSP with zero inline styles/scripts), `app.rovo` (`tag: ccp`), `app.compatibility` (`jira: required: true, confluence: required: false`).
- **Fail-Closed `asUser()` Security**: Every REST read runs strictly via `api.asUser()` (enforced by static red-team tests—zero `asApp()`). Missing baseline links and `/remotelink` endpoints fail closed on `401/403/429/5xx` with 1x bounded retry, guarded by TOCTOU anchor re-reads, `< 200 KiB` KVS bounds, and a 30-day TTL.

## Verification, Benchmark & Live Cloud E2E
- **96 / 96 Automated Tests**: Unit, 4-actor multiplayer team workflow (`Alice/Bob/Carol/Eve`), multi-tenant warm-container `serverInfo` isolation, atomic sharded `@forge/kvs` prefix queries (`cpsi3/cppi3/cpci3`) with shard-before-record delete & zero ghost rows on deleted/404 tickets, Forge gateway `api.atlassian.com` `raw.self` cross-site vendor Confluence block & split custom-domain URL protection, fail-closed `>256 KiB` Jira payload handling, MCP default `coding-agent` team parity with O(1) fallback & actor-deterministic workflow gate, anti-side-slot-bypass & multi-blocker sequential forward completion in `verify-handoff-receipt`, CVE-2012-2459 duplicate-leaf & POSIX `--flag=value` / unknown-flag CI guards, O(1) Confluence byline + shared memoization, 4 MiB Confluence ADF hashing, nested Confluence layout/expand AST + TinyLink decoding, fail-closed `/remotelink` `503/403`, workflow validator, 5-tool MCP, browser FIPS 180-4 SHA-256 parity, strict-CSP across all 3 UIs & SVG tabs, `forge lint` (`0` errors, `0` warnings), 5 red-team scanner checks, and automated repo-wide doc/link/schema parity verification.
- **36-Scenario Synthetic Benchmark**: **`36/36` exact 3-state match** (`100.0%` precision, `100.0%` recall, `12/12` fail-closed `CANNOT_VERIFY` safety) vs `73.3%` precision / `45.8%` recall for `issue.updated`.
- **Live Atlassian Cloud E2E (`one-atlas-xgel.atlassian.net`)**: Verified live across Jira (`CHK-1..3`), Confluence (`#4227350`), Jira Workflow Validator physical transition block, Rovo `Context Sentinel`, and `forge logs` (`0` runtime errors).

## Testing Instructions for Judges
1. **1-Click Production Installation Link (Jira + Optional Confluence)**:
   `https://developer.atlassian.com/console/install/66607ee2-c51e-4fe6-8624-8173eb44f9ef?signature=AYABeB3wYSXzeGle5DpSk%2BrxKhcAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwcxVM6oMk1oz0OGOKcNm%2FAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOV%2FO2UJEDGjHyhzfgIBEIA79QnbMyVA2W3KJYvfwpntNrAKWs3DegkGub5yCQpyd2kVXS7UaRyR4jo1xgzLA%2FInxfoXbgsCUPqazf8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFzit8dbBVstw%2Fffy%2FNaf1XAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMIYAB%2FW85yD9c7Dv1AgEQgDsnyTO1oHv%2FLVFRq5z9zCbgyvZzqVB6OWK1PhYbSmeHNPCe%2BxKIvPlOJBk0%2Bg1QeRGQDdF61%2FA4OUfcgAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbhy25r0MiaS8nXZC%2B5mLt8AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwn0%2BiRM8HTgfCrUBMCARCAO0DV0trYAaxUP9jfyU8qvPHNzfyl1hCxfb9zBNqexk6ONAHsk4xPkJCII8F1%2FlIlY6W0aLkEJDt3v0ZjAgAAAAAMAAAQAAAAAAAAAAAAAAAAAJYpsxIqmfw0Hy%2BjE3O90vL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJfiaftC1RzOYJP9Ov6K%2FHOURuZOYGmd%2ByVCzpAApEmwhbodauy8AJO4wSOVxpnQ1RGFtDRLIgruT2%2BFMEbp1pzwGk%3D&product=jira&product=confluence`
2. **Instant 30s Interactive Tour (Zero Setup)** or **Full Live Test**:
   - **30s Tour**: Open *any* Jira issue -> open **Context Checkpoint** -> click **30s interactive tour** -> test **`1. Pin v3` -> `2. Spec v4 Drift` (`Copy Recovery Delta`) -> `3. 403 Fail-Closed`**, then open **Proof & CI** and click **Verify Merkle proof** & **Simulate 1-byte tamper**.
   - **Live Multi-Tab Auto-Sync & Multiplayer Test**: Lock slot `coding-agent` on a Jira issue linked to a blocker and/or Confluence page. Open the Confluence page to see **`1 Agent Lock`** under the title, publish an edit, and switch back to your Jira tab to see automatic **`Review required` (`Live event synced`)** with zero clicks.
3. **Demo Video (`2m19s`, `1920x1080 30fps`, Public HD)**: `https://youtu.be/uN-Xsm7IQbI`
