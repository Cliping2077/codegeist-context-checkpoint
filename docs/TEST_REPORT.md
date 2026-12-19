# Verification, Live Cloud E2E & Benchmark Report (`docs/TEST_REPORT.md`)

Local verification on 2026-12-19. The original cloud checklist further below covers an earlier release. The current suite adds direction, missing-data, workflow, receipt, permission, race, transaction and setup checks. Two setup checks ensure that the app-specific endpoint, per-install enablement and OAuth guidance agree across the product and documentation. They do not perform an OAuth exchange.

## Hosted checks on 19 December

See [the external MCP test and two-account follow-up](LIVE_READ.md). The 3.5.0 production panel was checked in a separate Jira editor session without Confluence access. The 3.4.0 OAuth run used the first account. The app's scopes and server methods were unchanged between those runs. The four tests in `examples/stdio` are separate from the 100 app tests.

## Reproduce the two-reviewer case

Run `node examples/handoff.mjs` with Node 24. The result is a ten-step local simulation. [Walk through the recorded output](https://cliping2077.github.io/codegeist-context-checkpoint/walk/#step-6) or inspect the [test conditions](HANDOFF.md). On step six a fresh single-slot result coexists with an outstanding team review. On step seven the second reviewer clears it. The same new receipt now verifies.

---

## Jira Cloud review race · 18 December 2026

On the development installation, the shared slot on a synthetic test item was captured at 07:29:19 UTC. After a first title edit the panel showed one change. A second title edit was saved while the replacement prompt was open. The server rejected the stale confirmation and the timestamp was preserved. A fresh review and confirmation produced a new capture at 07:31:09 UTC. A subsequent check returned unchanged. See the [current evidence](../README.md) and [reproduction steps](INSTALL.md).

The new test used a single account. External MCP clients, cross-account access changes and the configured live validator were not retested end to end in this run. The 36 scenarios below are synthetic.

## 1. Automated Local Verification (`100 / 100 PASS`)

```bash
npm run build:ui        # Builds Issue Cockpit, Project Drift Radar, Confluence Spec Lock Byline, & preview workbench
npm run lint:manifest   # Official @forge/manifest@13.11.0 semantic validators + Jan-2027 app.rovo check: PASSED (0 errors, 0 warnings)
npm test                # 100/100 tests PASS
npm run benchmark       # 36/36 frozen synthetic scenarios exact match
```

| Test Suite | Tests | Scope Verified | Status |
|---|---|---|---|
| `reference/checkpoint.test.mjs` | 14 | Baseline deterministic comparison contract tests | **14 / 14 PASS** |
| `tests/core.checkpoint.test.mjs` | 14 | Canonical JSON, ADF links/marks, limits (`25/100/25`), TTL, Unicode/CRLF, injection safety | **14 / 14 PASS** |
| `tests/server.contract.test.mjs` | 6 | Jira `asUser`, personal slot ACL, spoofing defense, 403/404 redaction, concurrency `<= 3`, 429 retry, TOCTOU | **6 / 6 PASS** |
| `tests/ui.render.test.mjs` | 4 | Four states, CSP, escaping, missing evidence and recovery for readable expired baselines | **4 / 4 PASS** |
| `tests/manifest.lint.test.mjs` | 1 | `@forge/manifest` semantic validators + `app.rovo` across all 8 Forge module surfaces, 11 function handlers, & 3 UI resources | **1 / 1 PASS** |
| `tests/benchmark.24scenarios.test.mjs` | 1 | 36-scenario cross-product synthetic benchmark assertions | **1 / 1 PASS** |
| `tests/v2.grandprize.test.mjs` | 5 | Structural ADF section diff, Merkle proofs, Confluence `v12→v13` & 403 redaction, Project Radar & 5-slot cap | **5 / 5 PASS** |
| `tests/v3.connected-graph-and-ci.test.mjs` | 3 | Confluence `atlas_doc_format` AST section diff, Parent/Subtask drift, JQL discovery + batch lock, Offline CI Merkle Verifier | **3 / 3 PASS** |
| `tests/v4.workflow-and-skill.test.mjs` | 3 | `jira:workflowValidator` gate enforcement + `rovo:skill` & third-party agent bundle validation | **3 / 3 PASS** |
| `tests/v5.confluence-byline-and-ui.test.mjs` | 6 | Bidirectional Confluence reverse-impact index, site-UUID `installScope` canonicalization, & 3-UI strict-CSP + Incremental Recovery Delta checks | **6 / 6 PASS** |
| `tests/v9.event-pulse-mcp-verify-sandbox.test.mjs` | 3 | Zero-trust Forge event triggers, 5th MCP tool (`verify-handoff-receipt`), CLI flag parser, & Browser FIPS 180-4 SHA-256 parity | **3 / 3 PASS** |
| `tests/security.redteam.test.mjs` | 5 | Static Red-Team scanner: zero `asApp()`, zero raw network egress, zero XSS sinks, zero committed tokens, 4 least-privilege scopes | **5 / 5 PASS** |
| `tests/mcp-setup.test.mjs` | 2 | App endpoint parity, per-install enablement and OAuth guidance | **2 / 2 PASS** |
| `tests/v10.multiplayer-ast-and-doc-parity.test.mjs` | 33 | Shared permissions, revoked access, direction, incomplete evidence, stale confirmation, slot isolation, transactional updates, tenant separation, UI and documentation checks | **33 / 33 PASS** |

---

## 2. Historical cloud checklist from the initial build (`https://one-atlas-xgel.atlassian.net`)

Executed live against real Atlassian Forge Cloud (`ari:cloud:ecosystem::app/66607ee2-c51e-4fe6-8624-8173eb44f9ef`, installed on both Jira & Confluence):

| Live Test Gate | Cloud Resource / Input | Expected | Actual Live Cloud Result |
|---|---|---|---|
| **Live Issue Panel Mount** | `CHK-2` (`jira:issuePanel`) | Auto-resizes & renders 3 views (`Overview`, `Graph`, `Proof & CI`) + team/personal slots + 30s tour | **PASS** (`0` errors in `forge logs`) |
| **Earlier Rovo capture action** | `Context Sentinel` -> `capture-context-checkpoint` (`CHK-2`, `slot: coding-agent`) | Captures Jira + blocker `CHK-1` + Confluence `#4227350` | **PASS** (`UNCHANGED`, Receipt `CCP-V3-...`) |
| **Live Bidirectional Confluence Byline** | Confluence PRD `#4227350` (`v3 → v4` *Webhook Retry Policy*) | Native `confluence:contentBylineItem` flips `1 Agent Lock` -> `1 Lock (1 Drift!)` in O(1) metadata check | **PASS** (`1 Lock (1 Drift!)` rendered beneath Confluence page title) |
| **Live Physical Jira Workflow Gate** | Project `CHK` transition validator (`jira:workflowValidator`) on drifted `CHK-2` | Physically blocks transition in Jira Cloud with receipt ID (`0` write scopes) | **PASS** (Jira Cloud blocked transition with `Context Checkpoint Gate [CCP-V3-...]`) |
| **Live Merkle Receipt & Offline CI Gate** | `get-handoff-receipt` -> `node cli/verify-receipt.mjs --file pr.md --issue CHK-2` | Valid 3-leaf Merkle + claim-commitment proofs; blocks drifted or cross-issue replayed PRs | **PASS** (`exit 1` on drift/replay, `exit 0` when fresh) |
| **Live Forge Cloud Logs Audit** | `forge logs -e production` & `forge logs -e development` | Zero runtime errors, zero leaked credentials/PII | **PASS** (`0` runtime errors, `0` sensitive log lines) |

---

## 3. Synthetic 36-Scenario Cross-Product Benchmark (`npm run benchmark`)

| Method | Exact 3-State Match | Alert TP | Alert FP | Alert TN | Alert FN | Alert Precision | Alert Recall | Safe `CANNOT_VERIFY` Handling |
|---|---|---|---|---|---|---|---|---|
| **Static Handoff Snapshot** *(no post-handoff re-check)* | `12 / 36` | 0 | 0 | 12 | 24 | `0.0%` | `0.0%` | `0 / 12` |
| **Anchor `issue.updated` Heuristic** | `16 / 36` | 11 | 4 | 8 | 13 | `73.3%` | `45.8%` | `1 / 12` |
| **Context Checkpoint (Full Stack)** | **`36 / 36`** | **24** | **0** | **12** | **0** | **`100.0%`** | **`100.0%`** | **`12 / 12` (`0` unsafe green)** |
