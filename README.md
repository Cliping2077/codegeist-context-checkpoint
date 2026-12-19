# Context Checkpoint — Codegeist 2026

![Tests: 100/100 Passing](https://img.shields.io/badge/Tests-100%2F100_Passing-1F845A)
![Benchmark: 36/36 Exact](https://img.shields.io/badge/Synthetic_Benchmark-36%2F36_Exact_Match-0C66E4)
![Forge Modules: 8 Native](https://img.shields.io/badge/Forge_Modules-8_Native_+_5_MCP_Tools-0052CC?logo=atlassian&logoColor=white)
![Runs on Atlassian](https://img.shields.io/badge/Runs_on_Atlassian-Eligible-0052CC?logo=atlassian&logoColor=white)
![License: MIT](https://img.shields.io/badge/License-MIT-44546F)
[![Product Site](https://img.shields.io/badge/Live_Product_Site-GitHub_Pages-111827)](https://cliping2077.github.io/codegeist-context-checkpoint/)
[![Watch Demo](https://img.shields.io/badge/Demo_Video-YouTube_1080p_(2m16s)-FF0000?logo=youtube&logoColor=white)](https://youtu.be/4NQLQNiOCpY)

**The ticket stayed the same. The spec changed. Should the agent still ship?**

Capture what a coding agent was asked to build. Check again before handoff to see which requirements, dependencies or linked Confluence pages changed. A Jira workflow validator can stop a transition when a shared baseline needs review.

**Try it in under a minute.** Open a Jira issue, open Context Checkpoint and launch the sample tour. Switch back to the live issue to capture the `coding-agent` slot. Change the description, refresh and inspect the recovery delta. [Installation and test steps](docs/INSTALL.md)

### Replay the MCP sequence locally

From a fresh checkout with Node 24, run `node examples/replay.mjs`. It needs no account or network access. The [example](examples/replay.mjs) calls the same handlers as the Forge app, with simulated storage, Jira and Confluence. Only the page version changes. The original receipt goes from `LIVE_BASELINE_MATCHED` to `STALE_AGAINST_LIVE_GRAPH`. The attempt to replace a team capture returns `PANEL_REVIEW_REQUIRED`. This is a contract check. Live client setup is in the [test guide](docs/INSTALL.md).

### What the result covers

- A check uses the caller’s current permissions. The byline shows a neutral label until opened. Unreadable issues are omitted from discovery views.
- Team creation requires Browse Projects and Edit Issues. An owner or project administrator with those permissions can replace or delete a shared baseline in the issue panel. Confirmation is tied to the reviewed version. Agent and Radar actions cannot replace team locks.
- A single-slot MCP check leaves the transition verdict `NOT_EVALUATED`. Receipt verification also checks for outstanding team reviews. The configured Jira validator checks all active shared slots before a transition. Personal drafts cannot authorize a transition. Pending edits to tracked fields require a separate save and review.
- Receipts are unsigned. The CLI checks internal consistency, issue binding and age. Anyone can assemble a consistent document. Use `verify-handoff-receipt` against the live stored baseline for the named slot. The synthetic tour exports a different schema.
- Checks compare the captured and current states. A dependency that changes and then returns to its starting state can be missed. The new dependency encoding includes link direction. Review older captures with links before relying on them.

### What if the issue changes during approval?

We opened a replacement prompt on a Jira Cloud development installation and edited the same test item a second time. The server rejected the old confirmation. The prior team checkpoint stayed in place. After reviewing the new state we could replace it and recheck successfully. [Reproduce the race](docs/INSTALL.md) · [Video evidence by segment](docs/DEMO_VIDEO_SCRIPT.md)

| Open review | Second edit, stale confirmation | Fresh review accepted |
|---|---|---|
| ![Review open](docs/assets/team-review.jpg) | ![Server rejects stale confirmation](docs/assets/team-stale.jpg) | ![New team capture rechecked](docs/assets/team-verified.jpg) |

### Earlier interface and workflow examples

The Confluence byline now opens a permission-checked view. The workflow validator uses shared slots only. The tour requires an issue to open the panel.

![Context Checkpoint — Jira Issue Cockpit with 3-Way Drift & One-Click Copy Recovery Delta](docs/assets/jira-cockpit-drift-v8.png)

| Bidirectional Confluence Spec Lock Radar | Live Atlassian Cloud Physical Workflow Gate Block |
|---|---|
| ![Confluence Spec Lock Radar](docs/assets/confluence-spec-lock-v8.png) | ![Live Jira Cloud Workflow Gate Block](docs/assets/live-jira-workflow-gate.png) |

| Synthetic tour from a Jira issue | In-Browser FIPS 180-4 SHA-256 1-Byte Tamper Attack Blocked |
|---|---|
| ![30s Judge Sandbox & Live Event Sync](docs/assets/05_v9_judge_30s_interactive_sandbox.png) | ![In-Browser Merkle Tamper Proof](docs/assets/06_v9_merkle_tamper_proof.png) |

---

## 8-Module Bidirectional Atlassian Forge Architecture

```mermaid
flowchart LR
  subgraph AtlassianCloud["Atlassian Cloud (Caller Permissions via asUser)"]
    J["Jira Issue + Parent + Subtasks + Blockers"]
    C["Linked Confluence Specs (Nested Layout/Expand ADF AST + TinyLinks)"]
    KVS[("Forge KVS (Team & Personal SHA-256 Baselines, Digests and metadata)")]
  end

  subgraph ForgeApp["Context Checkpoint (Forge nodejs24.x — Zero External Egress)"]
    Core["Canonical JSON + Structural ADF Profiler + Binary SHA-256 Merkle Tree"]
    Panel["jira:issuePanel — Issue Cockpit, Topology SVG & 30s Judge Tour"]
    Byline["confluence:contentBylineItem — Bidirectional Spec Lock Radar"]
    Radar["jira:projectPage — Context Drift Radar & JQL Batch Lock"]
    Gate["jira:workflowValidator — Context Checkpoint Drift Gate"]
    Pulse["trigger — Zero-Plaintext Jira & Confluence Event Pulses"]
    MCP["rovo:mcp — 5 Deterministic MCP Tools + 1-Roundtrip Recovery Delta"]
    Skill["rovo:skill — Native & Open-Source SKILL.md Playbook"]
    Agent["rovo:agent — Context Sentinel"]
  end

  subgraph DevWorkflow["Coding Agents & Git / CI Pipelines"]
    IDE["Claude Code / Cursor / Codex / Rovo Studio (mcp.atlassian.com/forge/66607ee2-c51e-4fe6-8624-8173eb44f9ef)"]
    CI["cli/verify-receipt.mjs (Issue-Bound Offline unsigned receipt check)"]
  end

  J --> Core
  C --> Core
  J --> Pulse
  C --> Pulse
  Pulse --> KVS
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
| `jira:issuePanel` | `context-checkpoint-panel` | Human-first 3-view cockpit (`Overview`, `Graph`, `Proof & CI`) with Radial Integrity Ring, nested ADF section diffing, dynamic Curved Bezier SVG Topology, Visual Binary Merkle Tree Diagram, one-click `Copy Recovery Delta`, 30s synthetic tour from a test issue, & up to 5 named slots (team-shared `coding-agent`, `pre-pr`, `qa-handoff` + personal `default`) — **the panel and tour work without Rovo** |
| `jira:projectPage` | `context-drift-radar-page` | Project-wide **Context Drift Radar** with Freshness Donut Gauge (`—` neutral empty state when untracked), live search & filter pills, JQL active-issue discovery (`statusCategory != Done`), one-click batch team baseline lock, deduplicated parallel `asUser()` sweeps, and Sprint Readiness Markdown export |
| `confluence:contentBylineItem` | `context-checkpoint-confluence-byline` | Opens a permission-checked list of linked shared baselines. |
| `jira:workflowValidator` | `context-checkpoint-workflow-gate` | **Native Jira Workflow Transition Gate** (`company-managed` & `team-managed`) evaluating all active shared checkpoints on the work item in a single deduplicated `asUser()` graph read and blocking transitions on `REVIEW_REQUIRED`, `CANNOT_VERIFY`, or `NO_CHECKPOINT` — while allowing forward inbound blocker completion (`In Progress -> Done`) |
| `trigger` | `context-checkpoint-event-pulse` | **Event hints** (`avi:jira:updated:issue` & `avi:confluence:updated:page`) recording monotonic SHA-256 keyed numeric mutation pulses in Forge KVS with **zero `asApp()` calls and zero plaintext**, paired with **Zero-Click Tab-Focus Auto-Sync** across all 3 UIs |
| `rovo:mcp` | `context-checkpoint-mcp` | **5-Tool  Forge MCP Server** (`capture-context-checkpoint`, `check-context-checkpoint` with **1-roundtrip `recoveryDeltaBrief` & `driftedLiveContext`**, `list-project-checkpoints`, `get-handoff-receipt`, and **`verify-handoff-receipt`** live comparison against a stored baseline) |
| `rovo:skill` | `context-checkpoint-skill` | Dual-use **Agent Skill (`skills/context-checkpoint/SKILL.md`)** deployed natively into Rovo AND ready to drop directly into Claude Code (`examples/CLAUDE.md`), Cursor (`.cursor/rules/context-checkpoint.mdc`), Codex, or Antigravity |
| `rovo:agent` | `context-checkpoint-sentinel` | Native **Context Sentinel** Rovo Agent inside Jira & Rovo Chat (and assignable to Jira work items via Atlassian Studio *Work items* surface) |

---

## Connect an external coding agent

An administrator manages external access for this installation in **Atlassian Administration → Apps → Sites → your site → Connected apps → Context Checkpoint → Details → Tools**. External access is off by default. If a single **Enable tools** button is shown, it exposes all five tools, including capture. Use a test site, review the scope first and restore the original setting afterward. The issue panel works without this step.

Use the production app endpoint below with a remote HTTP MCP client. In Claude Code, run the command and then open `/mcp`. Complete OAuth, selecting the site with the enabled tools. Ask for `check-context-checkpoint` on an issue you can read in the `coding-agent` slot. A new issue should report `NO_CHECKPOINT`.

```sh
claude mcp add --transport http context-checkpoint https://mcp.atlassian.com/forge/66607ee2-c51e-4fe6-8624-8173eb44f9ef
```

[Setup and troubleshooting](docs/INSTALL.md) · [Client configuration](examples/mcp-client-config.json) · [Forge documentation](https://developer.atlassian.com/platform/forge/manifest-reference/modules/rovo-mcp/)

### When one green check still blocks a transition

[Open the interactive replay](https://cliping2077.github.io/codegeist-context-checkpoint/walk/#step-6). Select **Next** to see Bob’s review change the result. The values come from a recorded local run with synthetic accounts and data.

Run `node examples/handoff.mjs`. Three simulated users exercise the actual handlers and validator in ten stages. After Alice refreshes her slot, Bob's outstanding review still blocks the transition. The same receipt succeeds once he reviews it. A restricted viewer cannot see the work. [Reproduce all ten steps](docs/HANDOFF.md)

---

## Verification & 36-Scenario Synthetic Benchmark

Run the complete UI build, official `@forge/manifest` + `app.rovo` lint, **100 automated unit/multiplayer-team/multi-tenant/sharded-KVS/AST/TinyLink/red-team/workflow/skill/Confluence/event-pulse/5-tool-MCP/browser-SHA256/doc-parity tests**, and 36-scenario synthetic benchmark locally:

```bash
npm ci
npm run build:ui
npm run lint:manifest
npm test
npm run benchmark
```

| Comparator (36 Frozen Synthetic Scenarios) | Exact 3-State Match | Alert Precision | Alert Recall | Fail-Closed `CANNOT_VERIFY` Safety |
|---|---|---|---|---|
| Static Handoff Snapshot *(no re-check)* | `12 / 36` | `0.0%` | `0.0%` | `0 / 12` |
| `issue.updated` Timestamp Heuristic | `16 / 36` | `73.3%` | `45.8%` | `1 / 12` |
| **Context Checkpoint** | **`36 / 36`** | **`100.0%`** | **`100.0%`** | **`12 / 12` (`0` unsafe green)** |

---

## Documentation Index
- [Privacy Policy](PRIVACY.md)
- [Security Policy](SECURITY.md)
- [Security Architecture & Atlassian Marketplace Scope Justifications](docs/PRIVACY_AND_SECURITY.md)
- [Open-Source & Native Rovo Agent Skill (`SKILL.md`)](skills/context-checkpoint/SKILL.md)
- [CCP-V3 Receipt Schema & Offline CI Gate Reference](skills/context-checkpoint/references/receipt-verification.md)
- [Installation & Judge Walkthrough](docs/INSTALL.md)
- [Verification & Benchmark Report](docs/TEST_REPORT.md)
- [Technical Scope & Known Limitations](docs/LIMITATIONS.md)
- [Demo Video Storyboard & Script](docs/DEMO_VIDEO_SCRIPT.md)
- [Devpost Submission Copy](docs/DEVPOST_SUBMISSION_READY.md)

## Two readers, one checkpoint

[Read the Jira Cloud observations](docs/LIVE_READ.md#two-readers-one-checkpoint). A reader with access to the linked specification got a live match through MCP. A second Jira editor without Confluence access saw **Cannot verify** for the same shared checkpoint. The panel kept the original capture time visible.

## Production MCP check

[See the hosted test and three calls](https://github.com/Cliping2077/codegeist-context-checkpoint/blob/main/docs/LIVE_READ.md). A standalone MCP SDK client connected through OAuth to the production Forge endpoint. It checked a shared slot, retrieved the receipt and verified it against the live baseline. Workflow approval was not evaluated.

## Test the MCP protocol locally

Run `cd examples/stdio`, `npm ci --ignore-scripts` and `npm test` with Node 24. Each test starts a separate local server process over stdio. The MCP SDK client lists the three read tools, checks Alice’s baseline as Bob, retrieves the receipt and verifies it. [See the four cases](https://github.com/Cliping2077/codegeist-context-checkpoint/tree/main/examples/stdio). No Atlassian login is required.

The handlers are the app’s own. The stdio adapter, identities, data, permissions and storage are fixtures. These tests do not exercise the hosted Forge endpoint or OAuth.
