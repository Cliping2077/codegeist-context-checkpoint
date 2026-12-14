# Devpost Submission Copy — Grand-Prize Edition v2.0 (`docs/DEVPOST_SUBMISSION_READY.md`)

> **IMPORTANT BEFORE SUBMITTING**: Replace every `[FILL AFTER LIVE DEPLOY]` placeholder with your real verified installation link, live E2E notes, and YouTube demo URL. Only check bonus categories (`Best App with Atlassian MCP` / `Best Rovo Agents`) after verifying those modules live on your test site!

---

- **Project Title**: Context Checkpoint
- **Tagline**: Deterministic Jira & Confluence drift guard, Merkle receipts, and Rovo MCP tools for coding agents.
- **Primary Category**: Apps for Software Teams
- **Bonus Categories**:
  - Best App with Atlassian MCP (`rovo:mcp` — 4 deterministic tools)
  - Best Rovo Agents (`rovo:agent` — *Context Sentinel*)

---

## Inspiration
Software teams increasingly hand Jira work items off to AI coding agents (Claude Code, Cursor, Codex, Rovo Dev) backed by rich connected context—acceptance criteria in Jira, upstream blocking tasks marked `Done`, and architecture specs in Confluence.

An hour into implementation, reality shifts: a PM updates Section 2 of the Jira Acceptance Criteria, edits the linked Confluence PRD from `v12` to `v13`, or an engineer reopens an upstream database blocker. Relying on `issue.updated` timestamps creates alert fatigue on harmless label/comment edits while staying **100% blind** when a linked blocker reopens or a linked Confluence specification updates. Asking an LLM *"is my context still fresh?"* invites hallucination. Teams and agents need **deterministic, permission-safe proof** of whether the connected context they started with still holds.

## What it does
**Context Checkpoint** is a 4-module, cross-product Atlassian Forge platform spanning **Jira Cloud**, **Confluence Cloud**, **Atlassian MCP (`rovo:mcp`)**, and **Rovo Agents (`rovo:agent`)**—with zero external egress and zero LLM token cost:

1. **Jira Issue Cockpit (`jira:issuePanel`)**:
   - **Multi-Slot Named Agent Baselines**: Capture up to 5 independent SHA-256 baselines per issue (`default`, `coding-agent`, `pre-pr`, `qa-handoff`) without ever storing raw confidential prose in Forge KVS.
   - **Structural ADF Section & Facet Pinpointing**: Parses Atlassian Document Format ASTs into heading sections, checklists (`taskItem`), code blocks, tables, and embedded Smart Links—pinpointing *exact* modified sections (e.g., `Section "Acceptance Criteria" modified`, `Task checklist modified`) while ignoring noisy out-of-scope metadata (`assignee`, `labels`, comments, `Relates` links).
   - **Cross-Product Confluence Spec Version Tracking**: Automatically discovers linked Confluence Cloud pages from Jira Remote Links and ADF Smart Links, catching spec version drift (`v12 → v13`) even when the Jira ticket itself was never touched.
   - **Connected Context SVG Topology & Merkle PR Receipts**: Renders a native light/dark Atlassian Design Token SVG dependency/spec graph and generates one-click **Agent Handoff Contracts** and **SHA-256 Merkle Tree Verification Receipts (`CCP-V2-...`)** for Pull Requests.
2. **Project Context Drift Radar (`jira:projectPage`)**:
   - Project-sidebar command center that sweeps and re-verifies all of a user's active checkpoints across Jira and Confluence in parallel before standups or sprint releases, exporting a Markdown Readiness Report.
3. **4-Tool Atlassian MCP Server (`rovo:mcp`)**:
   - Exposes `capture-context-checkpoint`, `check-context-checkpoint`, `list-project-checkpoints`, and `get-handoff-receipt` so external coding agents can autonomously lock baselines at task start, verify freshness before opening a PR, and attach cryptographic proof.
4. **Context Sentinel (`rovo:agent`)**:
   - Native Rovo Agent inside Jira & Rovo Chat governed by strict anti-injection rules that invokes our deterministic Forge actions to audit issues or sweep projects on demand.

## How we built it
- **Forge Native Runtime (`nodejs24.x`)**: `@forge/api` (`read:jira-work`, `read:page:confluence`), `@forge/kvs` (`storage:app`), `@forge/resolver`, `@forge/bridge` (`view.theme.enable()`), `app.compatibility` (`jira: required: true, confluence: required: false`).
- **Fail-Closed Security Architecture**: Every Jira and Confluence REST call runs strictly as `api.asUser()` (never `asApp()`). KVS keys and Project Radar indexes store zero plaintext summaries, descriptions, Confluence titles, or raw `accountId`s. Missing links are probed under `asUser()` to distinguish genuine unlinks (`REVIEW_REQUIRED`) from `403`/`404` permission revocation (`CANNOT_VERIFY` with zero identifier leakage), guarded by pre/post anchor TOCTOU re-reads and a 30-day read-time TTL.

## Verification & Synthetic Benchmark
Validated by **43 automated unit, security ACL, cross-product, SSR strict-CSP, and `@forge/manifest` validation tests**, plus a **36-scenario frozen synthetic benchmark** (`12 UNCHANGED`, `12 REVIEW_REQUIRED`, `12 CANNOT_VERIFY`):
- **Context Checkpoint v2.0**: **`36/36` exact 3-state match** (`100.0%` alert precision, `100.0%` recall, `12/12` fail-closed `CANNOT_VERIFY` handling, `0` unsafe green fallbacks).
- **`issue.updated` Timestamp Heuristic Baseline**: `73.3%` precision / `45.8%` recall (`4` false positives on metadata edits, `13` false negatives across blocker reopenings, Confluence spec updates, and revoked permissions).
- Live E2E verification: `[FILL AFTER LIVE DEPLOY: summarize your live Jira + Confluence + Rovo Studio verification]`.

## Testing Instructions for Judges
1. **Install Link**: `[FILL AFTER LIVE DEPLOY]`
2. **Walkthrough**:
   - Open any Jira issue linked to a `Blocks` dependency (and optionally a Confluence page) -> open **Context Checkpoint** -> select `coding-agent` -> click **Capture checkpoint** (`Unchanged`).
   - View the **Topology Graph** and copy the **Agent Handoff Prompt** / **PR Receipt**.
   - Edit a section of the Jira description, reopen the blocking issue, or update the linked Confluence page -> click **Re-check** (`Review required` with exact section & version diff).
   - Open **Context Drift Radar** in the Jira Project sidebar -> click **Sweep & Re-verify All**.
   - Invoke **Context Sentinel** in Rovo Chat or call `check-context-checkpoint` via **Rovo Studio / Atlassian MCP**.
3. **Demo Video**: `[FILL AFTER LIVE DEPLOY: Public YouTube URL < 5:00]`
