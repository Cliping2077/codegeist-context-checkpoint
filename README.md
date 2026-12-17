# Context Checkpoint (v6.0) — Codegeist 2026

![Tests: 60/60 Passing](https://img.shields.io/badge/Tests-60%2F60_Passing-1F845A)
![Benchmark: 36/36 Exact](https://img.shields.io/badge/Benchmark-36%2F36_Exact_Match-0C66E4)
![Runs on Atlassian](https://img.shields.io/badge/Runs_on_Atlassian-Eligible-0052CC?logo=atlassian&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-44546F)
[![Product Site](https://img.shields.io/badge/Live_Product_Site-GitHub_Pages-111827)](https://cliping2077.github.io/codegeist-context-checkpoint/)

> **Bidirectional Jira ↔ Confluence cryptographic drift guard for AI coding agents, workflow transitions, and offline CI pipelines.**  
> 7 native Atlassian Forge modules: Interactive Jira Issue Cockpit (`jira:issuePanel`), Project Context Drift Radar (`jira:projectPage`), **Bidirectional Confluence Spec Lock Byline (`confluence:contentBylineItem` + dynamic live lock counter)**, Native Jira Workflow Transition Gate (`jira:workflowValidator`), 4-tool Atlassian MCP server (`rovo:mcp`), Native Rovo Skill (`rovo:skill`) + Open-Source `SKILL.md` Pack, and Assignable Context Sentinel Agent (`rovo:agent`) — built 100% on **Atlassian Forge** (`Runs on Atlassian` eligible, zero external egress, read-only scopes, zero runtime LLM cost).

---

## Why Context Checkpoint Exists

Modern engineering teams hand Jira tasks off to AI coding agents (Claude Code, Cursor, Codex, Copilot, Rovo Dev). While the agent is writing code:
1. A product manager updates **Section 2 ("Acceptance Criteria")** of the Jira description or publishes **version 2+** of the linked **Confluence Architecture PRD**;
2. A database engineer **reopens an upstream blocking Jira issue** (`Done → In Progress`) or cancels the **Parent Epic**.

Checking `issue.updated` causes false alarms on harmless label/comment edits while remaining **100% blind** when a linked blocker reopens or a linked Confluence specification changes. Asking an LLM *"is my context still valid?"* invites hallucination. **Context Checkpoint** replaces guesswork with deterministic SHA-256 Merkle evidence, fail-closed `asUser()` permission safety, and 5-layer workflow enforcement.

---

## 7-Module Bidirectional Atlassian Forge Architecture

```mermaid
flowchart LR
  subgraph AtlassianCloud["Atlassian Cloud (Caller Permissions via asUser)"]
    J["Jira Issue + Parent + Subtasks + Blockers"]
    C["Linked Confluence Specs (ADF AST + Version)"]
    KVS[("Forge KVS (Owner-Hashed SHA-256 Fingerprints, Zero Plaintext)")]
  end

  subgraph ForgeApp["Context Checkpoint v5.0 (Forge nodejs24.x — Zero External Egress)"]
    Core["Deterministic Canonical JSON + Structural ADF Profiler + Binary Merkle Tree"]
    Panel["jira:issuePanel — Flagship Cockpit, ADF Heatmap & Curved SVG Topology"]
    Byline["confluence:contentBylineItem — Bidirectional Spec Lock Radar"]
    Radar["jira:projectPage — Context Drift Radar & JQL Batch Capture"]
    Gate["jira:workflowValidator — Context Checkpoint Drift Gate"]
    MCP["rovo:mcp — 4 Deterministic MCP Tools"]
    Skill["rovo:skill — Native & Open-Source SKILL.md Playbook"]
    Agent["rovo:agent — Context Sentinel"]
  end

  subgraph DevWorkflow["Coding Agents & Git / CI Pipelines"]
    IDE["Claude Code / Cursor / Codex / Rovo Studio (mcp.atlassian.com/v2/mcp)"]
    CI["cli/verify-receipt.mjs (Offline Merkle Proof CI Gate)"]
  end

  J --> Core
  C --> Core
  Core <--> KVS
  Core --> Panel
  Core --> Byline
  Core --> Radar
  Core --> Gate
  Core --> MCP
  MCP --> Skill
  Skill --> Agent
  MCP <--> IDE
  IDE -->|"Embeds ccp-receipt-v3"| CI
```

| Forge Module | Key | Capability |
|---|---|---|
| `jira:issuePanel` | `context-checkpoint-panel` | Flagship 4-tab cockpit with Radial Integrity Ring, ADF Section Heatmap, Click-to-Inspect Curved Bezier SVG Topology, Visual Binary Merkle Tree Diagram, & up to 5 named slots (`default`, `coding-agent`, `pre-pr`, `qa-handoff`) — **works 100% deterministically even on Rovo-disabled sandboxes** |
| `jira:projectPage` | `context-drift-radar-page` | Project-wide **Context Drift Radar** with Freshness Donut Gauge, live search & filter pills, JQL untracked-issue discovery, one-click batch baseline capture, parallel `asUser()` sweeps, and Sprint Readiness Markdown export |
| `confluence:contentBylineItem` | `context-checkpoint-confluence-byline` | **Bidirectional Confluence Spec Lock Radar**: live `dynamicProperties` badge directly beneath the Confluence page title warning PMs/architects how many active Jira coding-agent baselines are locked to this PRD version (`v1 -> v2` drift & blocked transition alerts) |
| `jira:workflowValidator` | `context-checkpoint-workflow-gate` | **Native Jira Workflow Transition Gate** (`company-managed` & `team-managed`) blocking transitions when active checkpoints exhibit `REVIEW_REQUIRED` drift, `CANNOT_VERIFY`, or `NO_CHECKPOINT` — using **zero write scopes and zero `asApp()` escalation** |
| `rovo:mcp` | `context-checkpoint-mcp` | Exposes `capture-context-checkpoint`, `check-context-checkpoint`, `list-project-checkpoints`, and `get-handoff-receipt` via Atlassian Rovo MCP v2 (`https://mcp.atlassian.com/v2/mcp`) |
| `rovo:skill` | `context-checkpoint-skill` | Dual-use **Agent Skill (`skills/context-checkpoint/SKILL.md`)** deployed natively into Rovo AND ready to drop directly into Claude Code (`examples/CLAUDE.md`), Cursor (`.cursor/rules/context-checkpoint.mdc`), Codex, or Antigravity |
| `rovo:agent` | `context-checkpoint-sentinel` | Native **Context Sentinel** Rovo Agent inside Jira & Rovo Chat (and assignable to Jira work items via Atlassian Studio *Work items* surface) |

---

## Plug-and-Play Third-Party Coding Agent Setup (`https://mcp.atlassian.com/v2/mcp`)

Connect external coding agents directly to Context Checkpoint's `rovo:mcp` tools via Atlassian's official MCP v2 gateway:

- **Claude Code**:
  ```bash
  claude mcp add --transport http atlassian https://mcp.atlassian.com/v2/mcp
  cp examples/CLAUDE.md ./CLAUDE.md
  ```
- **Cursor / VS Code / Antigravity**:
  Add `examples/mcp-client-config.json` and `.cursor/rules/context-checkpoint.mdc` (or load `skills/context-checkpoint/SKILL.md`).

---

## Verification & 36-Scenario Cross-Product Benchmark

Run the complete build, official `@forge/manifest` lint, **60 automated unit/contract/red-team/workflow/skill/Confluence/cross-module/Recovery-Delta/UI tests**, and 36-scenario benchmark locally:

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
| **Context Checkpoint v5.0** | **`36 / 36`** | **`100.0%`** | **`100.0%`** | **`12 / 12` (`0` unsafe green)** |

---

## Documentation Index
- [Privacy Policy](PRIVACY.md)
- [Security & Atlassian Marketplace Scope Justifications](docs/PRIVACY_AND_SECURITY.md)
- [Open-Source & Native Rovo Agent Skill (`SKILL.md`)](skills/context-checkpoint/SKILL.md)
- [Installation & Judge Walkthrough](docs/INSTALL.md)
- [Verification & Benchmark Report](docs/TEST_REPORT.md)
- [Technical Scope & Known Limitations](docs/LIMITATIONS.md)
- [4-Minute Demo Video Script](docs/DEMO_VIDEO_SCRIPT.md)
- [Devpost Submission Copy](docs/DEVPOST_SUBMISSION_READY.md)
- [Independent Security / GPT-6.3 Audit Brief](docs/GPT63_AUDIT_BRIEF.md)
