# 2m19s Production Launch Film Storyboard & Script (`docs/DEMO_VIDEO_SCRIPT.md`)

Shipped Video: **`2m19s` (`1920x1080 30fps`, Public HD)** — `https://youtu.be/uN-Xsm7IQbI`

---

## Live Environment Setup (`https://one-atlas-xgel.atlassian.net`)
1. **Jira Software Project `CHK` ("Checkout Billing")**:
   - `CHK-1`: *"Provision signed S3 invoice export bucket"* (`Done`)
   - `CHK-2`: *"Implement async CSV invoice export worker"* (`is blocked by CHK-1`), with structured ADF headings (`## Acceptance Criteria`, `## Webhook Payload Contract`) and a linked Confluence PRD (`#4227350`).
   - `CHK-3`: *"Webhook retry idempotency"*
2. **Confluence Cloud Specification (`#4227350`)**:
   - *"Invoice Export Architecture PRD"* (`v3`) with multi-section specification headings.
3. **Jira Workflow Transition Validator**:
   - **Context Checkpoint Drift Gate** (`jira:workflowValidator`) attached to `CHK` project workflow transitions.

---

## Shot-by-Shot Storyboard & Voiceover (`00:00 – 02:19`)

### `00:00 – 00:26` · The Mid-Sprint Context Drift Failure Mode
- **Visual**: Jira issue `CHK-2` handed off to an AI coding agent while product and platform teammates keep shipping.
- **Narration**:
  > *"AI coding agents start with rich Jira and Confluence context—until reality moves mid-sprint. A PM updates the Confluence Architecture PRD, an engineer reopens an upstream blocker, and standard `issue.updated` timestamps stay completely blind. Meet **Context Checkpoint**: one cryptographic SHA-256 truth across Jira, Confluence, Rovo MCP, and CI."*

### `00:26 – 00:58` · Locking the Connected Graph (`jira:issuePanel`)
- **Visual**: Open **Context Checkpoint** on `CHK-2` (`Overview`, `Graph`, `Proof & CI` views). Select team slot **`coding-agent`** -> click **Capture checkpoint** -> inspect the 5-tier Curved Bezier SVG Topology (`Graph`) and SHA-256 Merkle commitment (`Proof & CI`).
- **Narration**:
  > *"Built 100% natively on Atlassian Forge with zero external egress and zero stored confidential prose, Context Checkpoint locks Jira ADF sections, hierarchy, blocking links, and Confluence PRD ASTs into a deterministic SHA-256 Merkle root—either live or via our 30-second interactive judge tour."*

### `00:58 – 01:36` · Bidirectional Confluence Blast-Radius & Zero-Click Drift Recovery
- **Visual**: Open Confluence `#4227350` showing **`Context Checkpoint · 1 Agent Lock`** beneath the title -> publish `v4` modifying *Webhook Retry SLA* -> byline flips to **`1 Lock (1 Drift!)`** (`Blast-Radius Alert` modal). Switch back to Jira `CHK-2` -> automatic tab-focus sync surfaces **`Review required` (`Live event synced`)** and one-click **`Copy Recovery Delta`**.
- **Narration**:
  > *"On Confluence, PMs see active coding-agent locks right under the page title. Publishing `v4` immediately flags the downstream blast radius, while Forge event pulses auto-sync Jira to `Review required`—generating a one-click incremental Recovery Delta Brief with live section excerpts so Claude Code or Cursor patches only what changed."*

### `01:36 – 02:19` · Hard Workflow Gate, Dark-Mode Project Radar & Offline CI Merkle Proof
- **Visual**:
  1. Attempt to transition drifted `CHK-2` in Jira Cloud -> physically blocked (`Transition failed · Context Checkpoint Gate [CCP-V3-...]`) with zero write scopes.
  2. Open **Context Drift Radar** (`jira:projectPage`, Dark Mode) -> click **Refresh all** & **Copy report**.
  3. Run `node cli/verify-receipt.mjs --file pr-body.md --issue CHK-2` + in-browser 1-byte tamper rejection (`84/84` automated tests, `36/36` synthetic benchmark).
- **Narration**:
  > *"Drifted transitions are physically blocked by our native Jira Workflow Validator, engineering leads sweep entire sprints in Context Drift Radar, and `cli/verify-receipt.mjs` blocks drifted, tampered, or replayed PRs 100% offline in CI. Context Checkpoint: build with verified context, ship with cryptographic proof."*
