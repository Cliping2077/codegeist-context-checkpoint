# Context Checkpoint (v3.0) — Codegeist 2026

> **Know when your coding agent is working from stale Jira & Confluence context.**  
> Deterministic cross-product context drift detection, structural ADF section pinpointing, SHA-256 Merkle verification receipts, Project Drift Radar, 4-tool Atlassian MCP server (`rovo:mcp`), and native Rovo Sentinel Agent (`rovo:agent`) — built 100% on **Atlassian Forge** (`Runs on Atlassian` eligible, zero external egress, zero runtime LLM cost).

---

## Why Context Checkpoint Exists

Modern engineering teams hand Jira tasks off to AI coding agents (Claude Code, Cursor, Codex, Copilot, Rovo Dev). While the agent is writing code:
1. A product manager updates **Section 2 ("Acceptance Criteria")** of the Jira description or publishes **version 13** of the linked **Confluence Architecture PRD**;
2. A database engineer **reopens an upstream blocking Jira issue** (`Done → In Progress`) or cancels the **Parent Epic**.

Checking `issue.updated` causes false alarms on harmless label/comment edits while remaining **100% blind** when a linked blocker reopens or a linked Confluence specification changes. Asking an LLM *"is my context still valid?"* invites hallucination. **Context Checkpoint** replaces guesswork with deterministic SHA-256 evidence and fail-closed `asUser()` permission safety.

---

## 4-Module Atlassian Forge Architecture

```mermaid
flowchart LR
  subgraph AtlassianCloud["Atlassian Cloud (Caller Permissions via asUser)"]
    J["Jira Issue + Parent + Subtasks + Blockers"]
    C["Linked Confluence Specs (ADF AST + Version)"]
    KVS[("Forge KVS (Owner-Hashed SHA-256 Fingerprints, Zero Plaintext)")]
  end

  subgraph ForgeApp["Context Checkpoint v3.0 (Forge nodejs24.x — Zero External Egress)"]
    Core["Deterministic Canonical JSON + Structural ADF Profiler + Binary Merkle Tree"]
    Panel["jira:issuePanel — 4-Tab Cockpit & 5-Tier SVG Topology"]
    Radar["jira:projectPage — Context Drift Radar & JQL Batch Capture"]
    MCP["rovo:mcp — 4 Deterministic MCP Tools"]
    Agent["rovo:agent — Context Sentinel"]
  end

  subgraph DevWorkflow["Coding Agents & Git / CI Pipelines"]
    IDE["Claude Code / Cursor / Codex / Rovo Studio"]
    CI["cli/verify-receipt.mjs (Offline Merkle Proof CI Gate)"]
  end

  J --> Core
  C --> Core
  Core <--> KVS
  Core --> Panel
  Core --> Radar
  Core --> MCP
  MCP --> Agent
  MCP <--> IDE
  IDE -->|"Embeds ccp-receipt-v3"| CI
```

| Forge Module | Key | Capability |
|---|---|---|
| `jira:issuePanel` | `context-checkpoint-panel` | 4-tab issue cockpit (`Scope & Structural Diff`, 5-tier `Topology Graph`, `Agent Handoff & CI Receipt`, `Audit Ledger`) + up to 5 named baseline slots (`default`, `coding-agent`, `pre-pr`, `qa-handoff`) |
| `jira:projectPage` | `context-drift-radar-page` | Project-wide **Context Drift Radar** with live JQL untracked-issue discovery, one-click batch baseline capture, parallel `asUser()` re-verification, and Sprint Readiness Markdown export |
| `rovo:mcp` | `context-checkpoint-mcp` | Exposes `capture-context-checkpoint`, `check-context-checkpoint`, `list-project-checkpoints`, and `get-handoff-receipt` via Atlassian MCP |
| `rovo:agent` | `context-checkpoint-sentinel` | Native **Context Sentinel** Rovo Agent inside Jira & Rovo Chat governed by strict deterministic tool-first guardrails |

---

## Key Technical Innovations

1. **Zero-Plaintext Structural ADF AST Pinpointing (Jira & Confluence)**
   - Decomposes Jira descriptions and Confluence `atlas_doc_format` pages into headings (`H1–H6`), task checklists (`taskItem`), code blocks (`codeBlock`), tables, and Smart Links.
   - Stores **only** canonical SHA-256 section hashes and numeric counts in Forge KVS (zero raw confidential text), yet pinpoints exact live drifted sections (`Section "Acceptance Criteria" modified`, `Confluence PRD v5 → v6 · Section "Webhook Retry Policy" modified`).
2. **Fail-Closed `asUser()` Permission Isolation**
   - Every Jira and Confluence call runs strictly via `api.asUser()` (enforced by automated static red-team tests).
   - Missing baseline links are probed under `asUser()` to separate genuine unlinks (`REVIEW_REQUIRED`) from `403`/`404` permission revocation (`CANNOT_VERIFY` with zero identifier, count, or title leakage), guarded by pre/post anchor TOCTOU re-reads.
3. **Offline Cryptographic SHA-256 Merkle PR Receipts (`cli/verify-receipt.mjs`)**
   - `get-handoff-receipt` embeds a `ccp-receipt-v3` JSON envelope with SHA-256 Merkle leaves and inclusion proofs inside the Markdown PR receipt.
   - Drop-in Bitbucket Pipelines, GitHub Actions, and Git `pre-push` hooks (`examples/`) verify receipts mathematically offline with **zero Jira API tokens in CI**.

---

## Verification & 36-Scenario Cross-Product Benchmark

Run the complete build, official `@forge/manifest` lint, 51 automated unit/contract/red-team/UI tests, and 36-scenario benchmark locally:

```bash
npm install
npm run build:ui
npm run lint:manifest
npm test
npm run benchmark
```

| Comparator (36 Frozen Synthetic Scenarios) | Exact 3-State Match | Alert Precision | Alert Recall | Fail-Closed `CANNOT_VERIFY` Safety |
|---|---|---|---|---|
| Static Handoff Snapshot *(no re-check)* | `12 / 36` | `0.0%` | `0.0%` | `0 / 12` |
| `issue.updated` Timestamp Heuristic | `16 / 36` | `73.3%` | `45.8%` | `1 / 12` |
| **Context Checkpoint v3.0** | **`36 / 36`** | **`100.0%`** | **`100.0%`** | **`12 / 12` (`0` unsafe green)** |

---

## Documentation Index
- [Installation & Judge Walkthrough](docs/INSTALL.md)
- [Verification & Benchmark Report](docs/TEST_REPORT.md)
- [Technical Scope & Known Limitations](docs/LIMITATIONS.md)
- [4-Minute Demo Video Script](docs/DEMO_VIDEO_SCRIPT.md)
- [Devpost Submission Copy](docs/DEVPOST_SUBMISSION_READY.md)
- [Independent Security / GPT-6.3 Audit Brief](docs/GPT63_AUDIT_BRIEF.md)
