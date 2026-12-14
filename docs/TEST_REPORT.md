# Verification & Cross-Product Benchmark Report (`docs/TEST_REPORT.md`)

Date: `2026-12-14` · App Version: `2.0.0` (4-Module Cross-Product Edition)

> **Transparency Notice**: Local unit, mock contract, cross-product simulation, SSR strict-CSP, and official `@forge/manifest@13.10.0` `FullValidationProcessor` results are strictly separated from live Atlassian Cloud E2E checks (`NOT RUN (Pending Live Site)` until executed under authenticated owner account).

---

## 1. Automated Verification Summary (`43 / 43 PASS`)

```bash
npm run build:ui        # Builds Issue Cockpit, Project Drift Radar, and interactive workbench
npm run lint:manifest   # Official @forge/manifest@13.10.0 FullValidationProcessor: PASSED (0 errors)
npm test                # 43/43 tests PASS (reference + core + ADF/Merkle + Cross-Product + Project Radar + UI CSP + Manifest)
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

*(Live Cloud E2E gates `T01–T09`, `T13–T14`, `T16`, `T17` remain marked `NOT RUN (Pending Owner Forge Login)` until executed on your Atlassian dev sites.)*

---

## 2. Synthetic 36-Scenario Cross-Product Benchmark (`npm run benchmark`)

36 hand-labeled synthetic scenarios (`12 UNCHANGED`, `12 REVIEW_REQUIRED`, `12 CANNOT_VERIFY`) spanning Jira fields, ADF sections/checklists/codeBlocks, blocking dependencies, and linked Confluence Cloud spec pages (`24` alert-positive scenarios, `12` alert-negative scenarios):

| Method | Exact 3-State Match | Alert TP | Alert FP | Alert TN | Alert FN | Alert Precision | Alert Recall | Safe `CANNOT_VERIFY` Handling |
|---|---|---|---|---|---|---|---|---|
| **Static Handoff Snapshot** *(no post-handoff re-check)* | `12 / 36` | 0 | 0 | 12 | 24 | `0.0%` | `0.0%` | `0 / 12` |
| **Anchor `issue.updated` Heuristic** | `16 / 36` | 11 | 4 | 8 | 13 | `73.3%` | `45.8%` | `1 / 12` |
| **Context Checkpoint v2.0 (Full Stack)** | **`36 / 36`** | **24** | **0** | **12** | **0** | **`100.0%`** | **`100.0%`** | **`12 / 12` (`0` unsafe green)** |
