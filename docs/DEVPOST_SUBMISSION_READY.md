# Devpost Submission Copy — Grand-Prize Edition v8.1 (`docs/DEVPOST_SUBMISSION_READY.md`)

> **READY FOR SUBMISSION**: 7-module Bidirectional Production App ARI (`v8.1` — `development v2.11.0` & `production v2.10.0`, both `Runs on Atlassian` eligible), Bold Human-First Atlassian UI + One-Click **Agent Recovery Delta Brief**, Pure-English Live Atlassian Cloud E2E Grand Slam (`one-atlas-xgel.atlassian.net`: Rovo `Context Sentinel` -> live Confluence `#4227350` byline `1 Lock (1 Drift!)` -> live Jira `Context Checkpoint Drift Gate` physically rejecting `CHK-2` transition `To Do -> In Progress` with `Transition failed`!), Live Product Site (`https://cliping2077.github.io/codegeist-context-checkpoint/`), Open-Source `SKILL.md` MCP Pack, Production Judge Installation Link, and Public 1080p YouTube Demo (`https://youtu.be/uN-Xsm7IQbI`, `2m18s`) are all verified and live!

---

- **Project Title**: Context Checkpoint
- **Tagline**: Cryptographic Jira & Confluence AST drift guard, Workflow & CI Merkle gates, Recovery Delta Briefs, and Rovo MCP + SKILL.md for coding agents.
- **Public Demo Video URL (YouTube, 2m19s 1080p)**: `https://youtu.be/uN-Xsm7IQbI`
- **Public Code Repository URL**: `https://github.com/Cliping2077/codegeist-context-checkpoint`
- **Live Product Site URL**: `https://cliping2077.github.io/codegeist-context-checkpoint/`
- **Public Privacy Policy URL**: `https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/PRIVACY.md`
- **Security Policy URL**: `https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/SECURITY.md`
- **Primary Category**: Apps for Software Teams
- **Bonus Categories**:
  - Best App with Atlassian MCP (`rovo:mcp` 4-tool server + open-source `skills/context-checkpoint/SKILL.md` for Claude Code, Cursor & Codex)
  - Best Rovo Agents (`rovo:agent` *Context Sentinel* + native `rovo:skill` playbook + Jira assignable work-item surface)

---

## Inspiration
Software teams increasingly hand Jira work items off to AI coding agents (Claude Code, Cursor, Codex, Rovo Dev) backed by connected organizational context—acceptance criteria in Jira, parent epics, subtasks, upstream blocking tasks marked `Done`, and architecture PRDs in Confluence.

Mid-implementation, context mutates: a PM updates **Section 2 ("Acceptance Criteria")** of the Jira description, publishes **v2** of the linked **Confluence Architecture PRD** modifying its *Webhook Retry Policy* section, or an engineer reopens an upstream database blocker (`CHK-1`). Relying on `issue.updated` timestamps creates false alarms on harmless label/comment edits while staying **100% blind** when a linked blocker reopens or a linked Confluence specification updates. Asking an LLM *"is my context still fresh?"* invites hallucination and leaks confidential text into prompts or app storage. Teams and agents need **deterministic, zero-trust, permission-safe proof** that the connected context they started with still holds—enforced across IDEs, Jira workflows, Confluence pages, and CI pipelines.

### Why Context Checkpoint Is Architecturally Different
Unlike LLM-prompt drift checkers or passive notification banners, **Context Checkpoint** guarantees four hard enterprise invariants:
- **Zero Runtime LLM Calls & Zero Stored Confidential Prose**: 100% deterministic SHA-256 ADF structural AST + Binary Merkle Tree (`ccp-receipt-v3`) stored as owner-hashed digests in Forge KVS—zero hallucination, zero external egress (`Runs on Atlassian` eligible).
- **Proven Fail-Closed Security (`CANNOT_VERIFY`)**: Strictly `api.asUser()` with zero `asApp()` escalation; if a linked blocker or Confluence page becomes `403`/`404`, verification fails closed with zero identifier leakage (`12/12` safe unknowns, `0` unsafe greens in benchmark).
- **Hard Physical Enforcement with Zero Write Scopes**: Native `jira:workflowValidator` physically blocks drifted Jira Cloud transitions (`Transition failed` with receipt ID) while `cli/verify-receipt.mjs` verifies PR Merkle proofs **completely offline in CI** (zero Jira credentials in GitHub Actions / Bitbucket Pipelines).
- **True Bidirectional Recovery Loop**: Confluence PMs see live **`1 Lock (1 Drift!)`** Blast-Radius alerts directly under the page title, and engineers click **`Copy Recovery Delta`** to feed a surgical incremental patch brief back to Claude Code / Cursor instead of starting over.

## What it does
**Context Checkpoint** is a **7-module, bidirectional cross-product Atlassian Forge platform** spanning **Jira Cloud**, **Confluence Cloud**, **Jira Workflow Validators**, **Atlassian MCP (`rovo:mcp`)**, **Rovo Skills (`rovo:skill`)**, **Rovo Agents (`rovo:agent`)**, and **Offline Git/CI Merge Gates**—with zero external egress (`Runs on Atlassian` eligible), read-only product scopes, and zero runtime LLM cost:

1. **Flagship Jira Issue Cockpit (`jira:issuePanel`)**:
   - **Linear × ADS Restraint, Radial Integrity Ring & One-Click Recovery Delta Brief**: Capture up to 5 independent SHA-256 baselines per work item (`default`, `coding-agent`, `pre-pr`, `qa-handoff`) while storing **zero raw confidential prose** in Forge KVS. Clean hero signal strip hides raw SHA-256 hex behind an opt-in toggle, and when drift hits, **Copy Recovery Delta** generates a surgical incremental re-alignment brief so Claude Code / Cursor patches *only* impacted sections instead of restarting. Works **100% deterministically even on Rovo-disabled judge/enterprise sites**.
   - **Cross-Product Structural ADF Section Heatmap**: Parses Jira descriptions and linked Confluence `atlas_doc_format` bodies into headings, checklists (`taskItem`), code blocks, tables, and Smart Links—rendering scannable section health chips and pinpointing *exact* drifted headings (`Section "Acceptance Criteria" modified`, `Confluence PRD v1 → v2 · Section "Webhook Retry Policy" modified`).
   - **Click-to-Inspect Curved Bezier Topology & Visual Merkle Tree Diagram**: Interactive 5-tier SVG graph (click any node to inspect live fingerprints & open in Jira/Confluence) plus an in-panel visual Binary SHA-256 Merkle Tree showing leaves rolling into the `CCP-V3` root.
2. **Bidirectional Confluence Spec Lock Radar (`confluence:contentBylineItem` + `dynamicProperties`)**:
   - **Two-Way Cross-Product Blast-Radius Awareness**: Right beneath any Confluence PRD page title, a live dynamic badge warns PMs and architects how many active Jira coding-agent baselines are locked to that specification version (`Context Checkpoint · 1 Lock (1 Drift!)`). Clicking it opens the **Spec Lock Radar** listing pinned Jira keys (`CHK-2`), `v1 → v2` version drift, mutated headings, and blocked workflow transitions—backed by a zero-plaintext reverse index (`cpc:v2:...`) under `api.asUser()`.
3. **Project Context Drift Radar (`jira:projectPage`)**:
   - Project command center with a Freshness Donut gauge, live search & status filters, JQL auto-discovery of untracked active issues, one-click batch baseline capture, parallel cross-product sweeps, and Sprint Readiness Markdown reports.
4. **Native Jira Workflow Transition Gate (`jira:workflowValidator`)**:
   - Attaches to `company-managed` or `team-managed` Jira workflow transitions to **automatically block status transitions** whenever active checkpoints show unacknowledged `REVIEW_REQUIRED` drift, `CANNOT_VERIFY`, or `NO_CHECKPOINT`—requiring **zero write scopes** and logging `WORKFLOW_GATE` events into the issue's Audit Ledger.
5. **4-Tool Atlassian MCP Server (`rovo:mcp`) + Dual-Use `SKILL.md` (`rovo:skill`) + Assignable `Context Sentinel` (`rovo:agent`) + Offline CI Gate (`cli/verify-receipt.mjs`)**:
   - Exposes `capture-context-checkpoint`, `check-context-checkpoint`, `list-project-checkpoints`, and `get-handoff-receipt` via `https://mcp.atlassian.com/v2/mcp`.
   - Ships `skills/context-checkpoint/SKILL.md` as **both** a native Forge `rovo:skill` module and an open-source Agent Skill bundle (`.cursor/rules/context-checkpoint.mdc`, `examples/CLAUDE.md`, `examples/mcp-client-config.json`), paired with our assignable `Context Sentinel` Rovo Agent (`Work items` surface enabled) and zero-dependency offline Merkle CI verifier (`node cli/verify-receipt.mjs`).

## How we built it
- **Forge Native Runtime (`nodejs24.x`)**: `@forge/api` (`read:jira-work`, `read:page:confluence`), `@forge/kvs` (`storage:app`), `@forge/resolver`, `@forge/bridge` (`view.theme.enable()`, auto-resizing Custom UI under strict default CSP with zero inline styles/scripts), `app.compatibility` (`jira: required: true, confluence: required: false`).
- **Fail-Closed `asUser()` Security**: Every Jira and Confluence call runs strictly via `api.asUser()` (enforced by automated static red-team tests—zero `asApp()` and zero offline user impersonation). KVS keys (`cp:v1:...`, `cp:v2:...`, `cps:v2:...`, `cpp:v2:...`) store zero plaintext summaries, descriptions, Confluence prose, or raw `accountId`s. Missing baseline links are probed under `asUser()` to distinguish genuine unlinks (`REVIEW_REQUIRED`) from `403`/`404` permission revocation (`CANNOT_VERIFY` with zero identifier leakage), guarded by pre/post anchor TOCTOU re-reads and a 30-day read-time TTL.

## Verification, Benchmark & Live Cloud E2E
- **60 / 60 Automated Tests**: Unit, security ACL, cross-product AST, bidirectional Confluence reverse-impact index, cross-module site-UUID `installScope` canonicalization across all 7 Forge modules, incremental Agent Recovery Delta Brief, workflow validator gate, `rovo:skill` compliance, SSR strict-CSP across all 3 Custom UI apps, `@forge/manifest` 7-module validation, offline CI Merkle tamper detection, and 5 static red-team security scanner tests.
- **36-Scenario Frozen Synthetic Benchmark**: Context Checkpoint achieved **`36/36` exact 3-state match** (`100.0%` precision, `100.0%` recall, `12/12` fail-closed `CANNOT_VERIFY` safety), compared against `73.3%` precision / `45.8%` recall for an `issue.updated` timestamp baseline.
- **Pure-English Live Cloud E2E Grand Slam (`one-atlas-xgel.atlassian.net`)**: Verified live across Jira (`CHK-1`, `CHK-2`, `CHK-3`), Confluence (`Invoice Export Architecture PRD`, `#4227350`), Jira Workflow Editor (`To Do -> In Progress -> Done`), Rovo Chat (`Context Sentinel`), and Rovo Studio (`Work items: ON`):
  1. Captured `default` baseline via live Rovo `Context Sentinel` (`CCP-V3-72C3F957552E`, `UNCHANGED`).
  2. Opened Confluence `#4227350` -> confirmed native `confluence:contentBylineItem` dynamically displayed **`Context Checkpoint · 1 Agent Lock`**.
  3. Edited `#4227350` *Webhook Retry Policy* and published `v4` -> reloaded -> native Confluence byline flipped live to **`Context Checkpoint · 1 Lock (1 Drift!)`**.
  4. Attached `Context Checkpoint Drift Gate` (`jira:workflowValidator`) to Jira Project `CHK` workflow and attempted to move `CHK-2` `To Do -> In Progress` -> **Jira Cloud physically blocked the transition (`Transition failed`)** with: `Context Checkpoint Gate [CCP-V3-D2CF3E5A332C]: Unacknowledged context drift (REVIEW_REQUIRED) in slot "default" on CHK-2 (Confluence: Invoice Export Architecture PRD:version)` — with **zero Forge runtime errors** (`forge logs`).

## Testing Instructions for Judges
1. **Production Installation Link (Jira + Optional Confluence)**:
   `https://developer.atlassian.com/console/install/66607ee2-c51e-4fe6-8624-8173eb44f9ef?signature=AYABeB3wYSXzeGle5DpSk%2BrxKhcAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwcxVM6oMk1oz0OGOKcNm%2FAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOV%2FO2UJEDGjHyhzfgIBEIA79QnbMyVA2W3KJYvfwpntNrAKWs3DegkGub5yCQpyd2kVXS7UaRyR4jo1xgzLA%2FInxfoXbgsCUPqazf8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFzit8dbBVstw%2Fffy%2FNaf1XAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMIYAB%2FW85yD9c7Dv1AgEQgDsnyTO1oHv%2FLVFRq5z9zCbgyvZzqVB6OWK1PhYbSmeHNPCe%2BxKIvPlOJBk0%2Bg1QeRGQDdF61%2FA4OUfcgAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbhy25r0MiaS8nXZC%2B5mLt8AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwn0%2BiRM8HTgfCrUBMCARCAO0DV0trYAaxUP9jfyU8qvPHNzfyl1hCxfb9zBNqexk6ONAHsk4xPkJCII8F1%2FlIlY6W0aLkEJDt3v0ZjAgAAAAAMAAAQAAAAAAAAAAAAAAAAAJYpsxIqmfw0Hy%2BjE3O90vL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJfiaftC1RzOYJP9Ov6K%2FHOURuZOYGmd%2ByVCzpAApEmwhbodauy8AJO4wSOVxpnQ1RGFtDRLIgruT2%2BFMEbp1pzwGk%3D&product=jira&product=confluence`
2. **3-Minute Judge Walkthrough (Works with OR without Rovo enabled)**:
   - Create `PROJ-1` (`Done`) and `PROJ-2` (`is blocked by PROJ-1`), and optionally paste a Confluence page URL in `PROJ-2`'s description.
   - Open **Context Checkpoint** on `PROJ-2` -> select slot `coding-agent` -> click **Capture checkpoint** (`Unchanged`) -> inspect **Graph** and **Proof & CI**.
   - Edit a section of `PROJ-2`'s description, reopen `PROJ-1`, or update a section of the linked Confluence page -> click **Re-check** (`Review required` with exact section & version diff and one-click **Copy Recovery Delta**).
   - *(Optional Workflow Gate)*: In Jira Workflow settings, attach validator **Context Checkpoint Drift Gate** to a status transition and confirm drifted work items are deterministically blocked with a `CCP-V3` receipt message.
   - *(If Rovo is enabled)*: Open **Ask Rovo -> Context Sentinel** (powered by `rovo:skill` + `rovo:mcp`) or connect Claude Code / Cursor via `https://mcp.atlassian.com/v2/mcp` + `skills/context-checkpoint/SKILL.md`, and open **Context Drift Radar** in the Jira project sidebar.
3. **Demo Video (`2m19s`, `1920x1080 30fps`, Public HD)**: `https://youtu.be/uN-Xsm7IQbI`
