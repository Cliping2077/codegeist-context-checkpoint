# Context Checkpoint (v9.0) — Codegeist 2026

![Tests: 63/63 Passing](https://img.shields.io/badge/Tests-63%2F63_Passing-1F845A)
![Benchmark: 36/36 Exact](https://img.shields.io/badge/Benchmark-36%2F36_Exact_Match-0C66E4)
![Forge Modules: 8 Native](https://img.shields.io/badge/Forge_Modules-8_Native_+_5_MCP_Tools-0052CC?logo=atlassian&logoColor=white)
![Runs on Atlassian](https://img.shields.io/badge/Runs_on_Atlassian-Eligible-0052CC?logo=atlassian&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-44546F)
[![Product Site](https://img.shields.io/badge/Live_Product_Site-GitHub_Pages-111827)](https://cliping2077.github.io/codegeist-context-checkpoint/)
[![Watch Demo](https://img.shields.io/badge/Demo_Video-YouTube_1080p_(2m19s)-FF0000?logo=youtube&logoColor=white)](https://youtu.be/uN-Xsm7IQbI)

> **Zero-trust, zero-click cryptographic Jira ↔ Confluence drift guard for AI coding agents, workflow transitions, and offline CI pipelines.**  
> **8 native Atlassian Forge module types** (**`Runs on Atlassian`** eligible across `development` & `production`): Human-First Jira Issue Cockpit (`jira:issuePanel` with **30s Empty-Site Interactive Judge Sandbox** & **In-Browser FIPS 180-4 SHA-256 Tamper Verifier**), Project Context Drift Radar (`jira:projectPage`), **Bidirectional Confluence Spec Lock Byline (`confluence:contentBylineItem`)**, Native Jira Workflow Transition Gate (`jira:workflowValidator`), **Zero-Trust Real-Time Event Pulse (`trigger` on `avi:jira:updated:issue` & `avi:confluence:updated:page` + Zero-Click Tab-Return Auto-Sync)**, **5-tool Self-Healing Atlassian MCP server (`rovo:mcp`)**, Native Rovo Skill (`rovo:skill`) + Open-Source `SKILL.md` Pack, and Assignable Context Sentinel Agent (`rovo:agent`) — with **zero external egress, zero stored confidential prose, read-only scopes, and zero runtime LLM cost**.

![Context Checkpoint v8.1 — Jira Issue Cockpit with 3-Way Drift & One-Click Copy Recovery Delta](docs/assets/jira-cockpit-drift-v8.png)

| Bidirectional Confluence Spec Lock Radar | Live Atlassian Cloud Physical Workflow Gate Block |
|---|---|
| ![Confluence Spec Lock Radar](docs/assets/confluence-spec-lock-v8.png) | ![Live Jira Cloud Workflow Gate Block](docs/assets/live-jira-workflow-gate.png) |

| Empty-Site 30s Judge Interactive Flight-Test & Live Event Sync | In-Browser FIPS 180-4 SHA-256 1-Byte Tamper Attack Blocked |
|---|---|
| ![30s Judge Sandbox & Live Event Sync](docs/assets/05_v9_judge_30s_interactive_sandbox.png) | ![In-Browser Merkle Tamper Proof](docs/assets/06_v9_merkle_tamper_proof.png) |

---

## Why Zero-Trust Cryptographic Guardrails Beat LLM Drift Checkers

Most context-drift tools either poll `issue.updated` (noisy on harmless edits, blind to Confluence/blocker changes) or feed confidential specs into an LLM and cache prose in app storage (non-deterministic, hallucination-prone, and blocked by enterprise security reviews). **Context Checkpoint** replaces guesswork with mathematical proof:

| Capability | `issue.updated` Polling | LLM-Prompt Drift Checkers | **Context Checkpoint v8.1** |
|---|---|---|---|
| **Determinism & Hallucination Risk** | High false positives; misses Confluence/blockers | Non-deterministic LLM prose judgments | **100% deterministic SHA-256 ADF AST + Binary Merkle Tree (`0` runtime LLM calls)** |
| **Confidential Prose Stored in App** | None | Often caches Jira/Confluence text | **Zero bytes of plaintext ever stored in Forge KVS** (owner-hashed digests only) |
| **Revoked Permission Safety (`403/404`)** | Blind or silent skip | Silent skip / false green | **Proven Fail-Closed `CANNOT_VERIFY` (`12/12`, `0` unsafe greens, `0` ID leakage)** |
| **Hard Enforcement** | Passive warning | Chat suggestion / banner | **Physical `jira:workflowValidator` block (`0` write scopes) + Offline Git/CI Merkle Gate (`0` Jira tokens in CI)** |
| **Bidirectional Recovery Loop** | One-way Jira only | Manual re-prompting | **Confluence `Blast-Radius Alert` Byline + One-Click `Copy Recovery Delta` for Claude Code / Cursor** |

---

## 8-Module Bidirectional Atlassian Forge Architecture

```mermaid
flowchart LR
  subgraph AtlassianCloud["Atlassian Cloud (Caller Permissions via asUser)"]
    J["Jira Issue + Parent + Subtasks + Blockers"]
    C["Linked Confluence Specs (ADF AST + Version)"]
    KVS[("Forge KVS (Owner-Hashed SHA-256 Fingerprints, Zero Plaintext)")]
  end

  subgraph ForgeApp["Context Checkpoint v8.1 (Forge nodejs24.x — Zero External Egress)"]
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
| `jira:issuePanel` | `context-checkpoint-panel` | Bold human-first 3-view cockpit (`Overview`, `Graph`, `Proof & CI`) with Radial Integrity Ring, ADF section diffing, Click-to-Inspect Curved Bezier SVG Topology, Visual Binary Merkle Tree Diagram, one-click `Copy Recovery Delta`, & up to 5 named slots (`default`, `coding-agent`, `pre-pr`, `qa-handoff`) — **works 100% deterministically even on Rovo-disabled sandboxes** |
| `jira:projectPage` | `context-drift-radar-page` | Project-wide **Context Drift Radar** with Freshness Donut Gauge, live search & filter pills, JQL untracked-issue discovery, one-click batch baseline capture, parallel `asUser()` sweeps, and Sprint Readiness Markdown export |
| `confluence:contentBylineItem` | `context-checkpoint-confluence-byline` | **Bidirectional Confluence Spec Lock Radar**: live `dynamicProperties` badge directly beneath the Confluence page title warning PMs/architects how many active Jira coding-agent baselines are locked to this PRD version (`v1 -> v2` drift & blocked transition alerts) |
| `jira:workflowValidator` | `context-checkpoint-workflow-gate` | **Native Jira Workflow Transition Gate** (`company-managed` & `team-managed`) blocking transitions when active checkpoints exhibit `REVIEW_REQUIRED` drift, `CANNOT_VERIFY`, or `NO_CHECKPOINT` — using **zero write scopes and zero `asApp()` escalation** |
| `trigger` | `context-checkpoint-event-pulse` | **Zero-Trust Real-Time Event Pulse** (`avi:jira:updated:issue` & `avi:confluence:updated:page`) recording SHA-256 keyed numeric mutation pulses in Forge KVS with **zero `asApp()` calls and zero plaintext**, paired with **Zero-Click Tab-Focus Auto-Sync** across all 3 UIs |
| `rovo:mcp` | `context-checkpoint-mcp` | **5-Tool Self-Healing Atlassian MCP v2 Server** (`capture-context-checkpoint`, `check-context-checkpoint` with **1-roundtrip embedded `recoveryDeltaBrief`**, `list-project-checkpoints`, `get-handoff-receipt`, and **`verify-handoff-receipt`** dual cryptographic + live-graph PR verifier) |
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

Run the complete build, official `@forge/manifest` lint, **63 automated unit/contract/red-team/workflow/skill/Confluence/event-pulse/5-tool-MCP/browser-SHA256/UI tests**, and 36-scenario benchmark locally:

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
| **Context Checkpoint v9.0** | **`36 / 36`** | **`100.0%`** | **`100.0%`** | **`12 / 12` (`0` unsafe green)** |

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
