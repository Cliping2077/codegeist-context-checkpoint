# Verification, Live Cloud E2E & Benchmark Report (`docs/TEST_REPORT.md`)

Date: `2026-12-14` · App Version: `3.0.0` (Forge Production Release `[2.2.0]` / Development `[2.3.0]`)

---

## 1. Automated Local Verification (`51 / 51 PASS`)

```bash
npm run build:ui        # Builds Issue Cockpit, Project Drift Radar, and interactive workbench
npm run lint:manifest   # Official @forge/manifest@13.10.0 FullValidationProcessor: PASSED (0 errors)
npm test                # 51/51 tests PASS
npm run benchmark       # 36/36 frozen synthetic scenarios exact match
```

| Test Suite | Tests | Scope Verified | Status |
|---|---|---|---|
| `reference/checkpoint.test.mjs` | 14 | Unmodified baseline v0.1 contract tests | **14 / 14 PASS** |
| `tests/core.checkpoint.test.mjs` | 14 | Canonical JSON, ADF links/marks, limits, TTL, Unicode/CRLF, injection safety | **14 / 14 PASS** |
| `tests/server.contract.test.mjs` | 6 | Jira `asUser`, owner KVS ACL, spoofing defense, 403/404 redaction, concurrency `<= 3`, 429 retry, TOCTOU | **6 / 6 PASS** |
| `tests/ui.render.test.mjs` | 2 | Issue Cockpit SSR 4-state rendering, strict Forge CSP (zero inline styles/scripts), XSS escaping | **2 / 2 PASS** |
| `tests/manifest.lint.test.mjs` | 1 | Official `@forge/manifest` `FullValidationProcessor` across all 4 modules & 6 handlers | **1 / 1 PASS** |
| `tests/benchmark.24scenarios.test.mjs` | 1 | 36-scenario cross-product synthetic benchmark assertions | **1 / 1 PASS** |
| `tests/v2.grandprize.test.mjs` | 5 | Structural ADF section diff, Merkle proofs, Confluence `v12→v13` & 403 redaction, 4-tool MCP, Project Radar & 5-slot cap | **5 / 5 PASS** |
| `tests/v3.connected-graph-and-ci.test.mjs` | 3 | Confluence `atlas_doc_format` AST section diff, Parent/Subtask drift, JQL auto-discovery + batch capture, Offline CI Merkle Receipt Verifier (`cli/verify-receipt.mjs`) | **3 / 3 PASS** |
| `tests/security.redteam.test.mjs` | 5 | Static Red-Team scanner: zero `asApp()`, zero raw network egress, zero XSS sinks, zero committed tokens, least-privilege scopes | **5 / 5 PASS** |

---

## 2. Live Atlassian Cloud End-to-End Verification (`https://one-atlas-xgel.atlassian.net`)

Executed live on `2026-12-14` against real Atlassian Forge Cloud (`ari:cloud:ecosystem::app/66607ee2-c51e-4fe6-8624-8173eb44f9ef`, Installation ID `2147133a-2dd9-4136-9f2b-28488fce0a4c` connected to both Jira & Confluence):

| Live Test Gate | Cloud Resource / Input | Expected | Actual Live Cloud Result |
|---|---|---|---|
| **Live Issue Panel Mount** | `CHK-2` (`jira:issuePanel`) | Auto-resizes & renders 4 tabs + 4 preset slots | **PASS** (Rendered `NO CHECKPOINT`, slots, `Topology Graph`, `0` errors in `forge logs`) |
| **Live Rovo Agent & MCP Capture** | `Context Sentinel` -> `capture-context-checkpoint` (`CHK-2`, `slot: coding-agent`) | Captures Jira + localized `被以下事务阻止` blocker `CHK-1` + Confluence `#4227350` | **PASS** (`2026-12-14T06:34:50.458Z`, `UNCHANGED`, Receipt `CCP-V3-FA42243DCF55`, Merkle root `fa42243dcf55...`) |
| **Live 3-Way Cross-Product Drift** | Edit `CHK-2` *Acceptance Criteria* + reopen `CHK-1` (`完成 → 进行中`) + edit Confluence `#4227350` *Webhook Retry Policy* (`v1 → v2`) | Returns `REVIEW_REQUIRED` pinpointing exact Jira & Confluence AST sections | **PASS** (`Context Sentinel` reported `REVIEW_REQUIRED`: `CHK-2` section `"Acceptance Criteria"`, blocker `CHK-1` status, Confluence PRD `v1 → v2` section `"Webhook Retry Policy"`) |
| **Live Merkle Receipt & Offline CI Gate** | `get-handoff-receipt` (`CHK-2`, `coding-agent`) -> `node cli/verify-receipt.mjs` | Valid 3-leaf Merkle proofs (`anchor:66401`, `jira-dep:66400`, `confluence:4227350`); CI blocks drifted PR | **PASS** (Receipt `CCP-V3-7D9274C0477A`, `cli/verify-receipt.mjs` exited `1` with `CONTEXT_NOT_FRESH`) |
| **Live Project Sweep (`list-project-checkpoints`)** | Project `CHK` (`Checkout Billing`) | Sweeps tracked checkpoints & discovers untracked issues (`CHK-1`, `CHK-3`) via JQL | **PASS** (`Total Tracked: 1`, `Freshness: 0%`, `Untracked Discovered: 2`) |
| **Live Forge Cloud Logs Audit** | `forge logs -e development --limit 30` | Zero runtime errors, zero leaked credentials/PII | **PASS** (`0` runtime errors, `0` sensitive log lines) |

*(Note: Optional two-account cross-user live test `T07/T08/T13` and second-site blind install `T17` can be additionally verified by inviting a second test user or installing the Production Distribution Link onto a second free site.)*

---

## 3. Synthetic 36-Scenario Cross-Product Benchmark (`npm run benchmark`)

| Method | Exact 3-State Match | Alert TP | Alert FP | Alert TN | Alert FN | Alert Precision | Alert Recall | Safe `CANNOT_VERIFY` Handling |
|---|---|---|---|---|---|---|---|---|
| **Static Handoff Snapshot** *(no post-handoff re-check)* | `12 / 36` | 0 | 0 | 12 | 24 | `0.0%` | `0.0%` | `0 / 12` |
| **Anchor `issue.updated` Heuristic** | `16 / 36` | 11 | 4 | 8 | 13 | `73.3%` | `45.8%` | `1 / 12` |
| **Context Checkpoint v3.0 (Full Stack)** | **`36 / 36`** | **24** | **0** | **12** | **0** | **`100.0%`** | **`100.0%`** | **`12 / 12` (`0` unsafe green)** |
