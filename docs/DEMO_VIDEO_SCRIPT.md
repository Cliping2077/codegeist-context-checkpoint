# Championship 4-Minute YouTube Demo Script (`docs/DEMO_VIDEO_SCRIPT.md`)

Target length: **3:55 – 4:20** (Codegeist 2026 hard cap: `< 5:00`, Public YouTube, English audio or crisp English voiceover + captions, zero copyrighted background music).

---

## Pre-Recording Setup on Your Free Jira + Confluence Test Site (5 mins)
1. Create a Jira Software project `CHK` ("Checkout Billing").
2. Create **Confluence Page** `"Invoice Export Architecture PRD"` (say, `v1` or `v2`).
3. Create **Issue `CHK-2`**: `"Finalize invoice ledger DB schema"` -> transition status to **`Done`**.
4. Create **Issue `CHK-1`**: `"Implement batch invoice CSV export worker"`:
   - In Description, add two headings:
     - `## Acceptance Criteria` (with bullet `"UTF-8 CSV only, max 10,000 rows"` + a checklist item `[ ] Verify rate-limit headers`)
     - `## API Contract` (with a code block `POST /v1/exports/invoices`)
   - Link **`CHK-1` is blocked by `CHK-2`**.
   - Link the Confluence page `"Invoice Export Architecture PRD"` (paste its URL into `CHK-1` description or click *Link -> Confluence page*).
5. Create **Issue `CHK-3`**: `"Webhook retry idempotency"` and capture a checkpoint on it so the Project Drift Radar has multiple rows.

---

## Shot-by-Shot Storyboard & English Voiceover

### 00:00 – 00:35 · The Real Failure Mode ("Stale Agent Context")
- **Screen**: Split screen — Jira issue `CHK-1` on the left (showing `CHK-2: Done` and linked Confluence PRD), IDE / Rovo Studio on the right.
- **Voiceover**:
  > *"Coding agents now start with great connected context from Jira and Confluence. At 9:00 AM, an agent picks up `CHK-1`—the upstream schema blocker `CHK-2` is Done, and the Confluence PRD specifies CSV export. By 10:00 AM, a product manager updates the Confluence PRD to version 2, edits the Acceptance Criteria section in Jira, and a database engineer reopens `CHK-2`. Standard `issue.updated` checks completely miss linked blocker and Confluence changes—so the agent keeps coding against stale context. Meet **Context Checkpoint**."*

### 00:35 – 01:25 · Issue Cockpit, Named Agent Slots & SVG Topology (`jira:issuePanel`)
- **Screen**: Open **Context Checkpoint** on `CHK-1`. Select slot `coding-agent` -> click **Capture checkpoint**. Click through **Scope & Structural Diff**, **Topology Graph**, and **Agent Handoff & PR Receipt**.
- **Voiceover**:
  > *"Built 100% natively on Atlassian Forge with zero external egress and zero LLM cost, Context Checkpoint lets humans or agents lock named SHA-256 baselines—like `default`, `coding-agent`, or `pre-pr`—without ever storing raw confidential text in Forge KVS. Watch how adding a noisy label or changing Assignee keeps the status green `Unchanged`. In the **Topology Graph** tab, we visualize upstream blockers, downstream consumers, and linked Confluence spec versions in one deterministic graph—and copy a Merkle-root-bound Agent Handoff Contract in one click."*

### 01:25 – 02:20 · Live Cross-Product Drift Detection (ADF Section + Blocker + Confluence Version)
- **Screen**:
  1. Edit only the `Acceptance Criteria` bullet on `CHK-1`.
  2. Reopen `CHK-2` from `Done` to `In Progress`.
  3. Edit and publish the linked Confluence PRD (`v1 → v2`).
  4. Return to `CHK-1` and click **Re-check**.
- **Voiceover**:
  > *"Now let's simulate real team drift while an agent is coding: we edit a bullet under Acceptance Criteria, reopen upstream blocker `CHK-2`, and publish a new version of the linked Confluence PRD. Clicking **Re-check** switches immediately to `Review required`—pinpointing specifically that Section 'Acceptance Criteria' changed, `CHK-2` status drifted, and the Confluence PRD jumped from `v1` to `v2`, even without storing a single word of historical prose."*

### 02:20 – 03:05 · Live Agent Interception via `rovo:mcp` & Native `rovo:agent` (`Context Sentinel`)
- **Screen**: Open **Rovo Chat (`Context Sentinel` agent)** or **Rovo Studio / MCP Client** and invoke `check-context-checkpoint` + `get-handoff-receipt` for `CHK-1` (`slot: "coding-agent"`).
- **Voiceover**:
  > *"Through our 4-tool `rovo:mcp` server and native **Context Sentinel** Rovo Agent, coding agents autonomously capture baselines at handoff, re-check before opening a pull request, and stop immediately when drift is returned by the deterministic Forge engine—never relying on LLM guesswork. When fresh, `get-handoff-receipt` generates a cryptographic SHA-256 Merkle Verification Receipt ready to paste directly into the PR."*

### 03:05 – 03:45 · Fail-Closed Permission Security & Project Drift Radar (`jira:projectPage`)
- **Screen**:
  1. Briefly show a second account (or restricted dependency) returning orange-red **`Cannot verify`** (`Some captured context is unavailable`) with zero leaked IDs or titles.
  2. Click **Context Drift Radar** in the Jira Project sidebar (`jira:projectPage`) -> click **Sweep & Re-verify All** -> click **Copy Readiness Report**.
- **Voiceover**:
  > *"Every read executes strictly via `asUser()`. If permissions on a captured blocker or Confluence page are revoked, Context Checkpoint fails closed to `Cannot verify`—never showing false green and never leaking restricted keys or titles. And at the project level, **Context Drift Radar** sweeps every active checkpoint across Jira and Confluence in parallel before standup or release."*

### 03:45 – 04:10 · Closing & Verified Engineering Rigor
- **Screen**: Show the 36-scenario benchmark table (`36/36` exact match vs `45.8%` recall for `issue.updated`) and clean 1-click Forge install link.
- **Voiceover**:
  > *"Backed by 43 automated contract tests and a 36-scenario cross-product benchmark, Context Checkpoint helps software teams and AI coding agents build with verified context—and ship with confidence."*
