# Verification & Synthetic Benchmark Report (`docs/TEST_REPORT.md`)

Date: `2026-12-14` · App Version: `1.0.0`

> **Transparency & Honesty Notice**: Per project governance (`AGENTS.md` / `03_acceptance_and_demo.md`), local unit, mock service contract, SSR UI security, and manifest lint checks are strictly separated from live Jira Cloud site E2E verification. Any check requiring live Atlassian Cloud credentials is explicitly marked **`NOT RUN (Pending Live Site)`** until executed on an authenticated developer site.

---

## 1. Reproduction Commands (All Passing Locally)

```bash
npm run build:ui        # Builds Custom UI bundle into static/issue-panel/build/
npm run lint:manifest   # Runs official @forge/manifest@13.10.0 FullValidationProcessor (0 errors)
npm test                # Runs 38 automated tests across reference, core, server contract, UI SSR, benchmark, and manifest lint
npm run benchmark       # Outputs 24-scenario synthetic evaluation JSON metrics
```

---

## 2. Acceptance Matrix (`T01`–`T18`)

| ID | Scenario / Event | Expected Behavior | Automated Local Status (`2026-12-14`) | Live Jira Cloud E2E Status |
|---|---|---|---|---|
| T01 | No checkpoint captured yet | `NO_CHECKPOINT` | **PASS** (`tests/core.checkpoint.test.mjs`, `tests/server.contract.test.mjs`, `tests/ui.render.test.mjs`) | `NOT RUN (Pending Live Site)` |
| T02 | Identical task and blocking dependencies | `UNCHANGED` | **PASS** (`tests/core.checkpoint.test.mjs`, `tests/server.contract.test.mjs`) | `NOT RUN (Pending Live Site)` |
| T03 | Acceptance criteria in `description` edited | `REVIEW_REQUIRED` (`description`) | **PASS** (ADF text, marks & link href changes verified) | `NOT RUN (Pending Live Site)` |
| T04 | Blocking dependency reopened (`Done` -> `Open`) | `REVIEW_REQUIRED` (`dependency status`) | **PASS** (`tests/server.contract.test.mjs`) | `NOT RUN (Pending Live Site)` |
| T05 | New visible blocking dependency added | `REVIEW_REQUIRED` (`dependencySet`) | **PASS** (`tests/server.contract.test.mjs`) | `NOT RUN (Pending Live Site)` |
| T06 | Old dependency unlinked while still readable | `REVIEW_REQUIRED` (`dependencySet`) | **PASS** (`tests/server.contract.test.mjs`) | `NOT RUN (Pending Live Site)` |
| T07 | Dependency permission revoked (`403`/`404`) | `CANNOT_VERIFY`, zero ID/key/hash/count leakage | **PASS** (Mock contract verified; zero `10002`/`CHK-2` in output) | `NOT RUN (Pending 2-Account Live E2E)` |
| T08 | Anchor issue inaccessible (`403`/`404`) | `CANNOT_VERIFY` (`ANCHOR_UNAVAILABLE`), hides stored `checkpointAt` | **PASS** (`tests/server.contract.test.mjs`) | `NOT RUN (Pending 2-Account Live E2E)` |
| T09 | Update `assignee` / `labels` / `updated` / `Relates` link | `UNCHANGED` | **PASS** (`tests/core.checkpoint.test.mjs`, `tests/server.contract.test.mjs`) | `NOT RUN (Pending Live Site)` |
| T10 | Reordered link array / duplicate dependency IDs | Reordered -> `UNCHANGED`; duplicate -> deduplicated in adapter / rejected in core | **PASS** (`tests/core.checkpoint.test.mjs`) | N/A (Pure logic) |
| T11 | `429`/`5xx`, timeout, `> 10` dependencies, `> 256 KiB` field, concurrency `<= 3` | Single `429` recovers; persistent `429`/`5xx` or overflow -> `CANNOT_VERIFY` | **PASS** (Verified concurrency `<= 3` & bounded retry) | `NOT RUN (Optional live check)` |
| T12 | Concurrent anchor edit during dependency read (TOCTOU) | `CANNOT_VERIFY` (`CONCURRENT_MODIFICATION`) | **PASS** (`tests/server.contract.test.mjs`) | N/A (Deterministic fault simulation) |
| T13 | User B spoofs User A's `accountId` or cross-site `cloudId` | Cannot read, replace, or delete User A's checkpoint | **PASS** (Verified on both UI resolver & MCP action) | `NOT RUN (Pending 2-Account Live E2E)` |
| T14 | Delete, explicit replace confirmation, 30-day TTL expiry | Unconfirmed overwrite rejected (`CONFIRM_REPLACE_REQUIRED`); expired -> `CANNOT_VERIFY` (`EXPIRED_BASELINE`) | **PASS** (`tests/server.contract.test.mjs`) | `NOT RUN (Pending Live Site)` |
| T15 | HTML (`<script>`, `<img onerror>`) & prompt injection in fields | Escaped as literal text; zero HTML execution; deterministic hash unaffected | **PASS** (`tests/core.checkpoint.test.mjs`, `tests/ui.render.test.mjs`) | `NOT RUN (Pending Live Site)` |
| T16 | Rovo MCP `check-context-checkpoint` invoked by same user | Shares exact deterministic status with UI; returns minimal read-only metadata | **PASS** (`tests/server.contract.test.mjs`) | `NOT RUN (Pending Rovo Studio Live Test)` |
| T17 | Clean installation & consent on second Jira Cloud site | Judges can install and test without developer credentials | `NOT RUN` | `NOT RUN (Pending 2nd Live Site)` |
| T18 | Narrow panel layout, strict CSP, single-flight click guard | Zero inline styles/scripts; `inFlightRef` prevents overlapping writes | **PASS** (SSR CSP audit + `manifest.yml` full lint) | `NOT RUN (Pending Live Browser UI)` |

---

## 3. Synthetic 24-Scenario Benchmark (`npm run benchmark`)

All 24 scenarios in `fixtures/synthetic_24_scenarios.mjs` are **synthetic state transitions** with hand-frozen ground-truth labels (`8 UNCHANGED`, `8 REVIEW_REQUIRED`, `8 CANNOT_VERIFY`). Positive alert class = review or manual verification needed (`expectedStatus !== 'UNCHANGED'`, 16 positives / 8 negatives).

| Method | Exact 3-State Match | Alert TP | Alert FP | Alert TN | Alert FN | Alert Precision | Alert Recall | Safe `CANNOT_VERIFY` Handling |
|---|---|---|---|---|---|---|---|---|
| **Static Handoff Snapshot** *(simplified control: no post-handoff check)* | `8 / 24` | 0 | 0 | 8 | 16 | `0.0%` | `0.0%` | `0 / 8` (unsafe silent pass) |
| **Anchor `updated`-Timestamp Heuristic** *(alerts iff `anchor.updated` changed)* | `12 / 24` | 8 | 3 | 5 | 8 | `72.7%` | `50.0%` | `1 / 8` (misses dependency 403/404/503) |
| **Context Checkpoint (Full Service Stack)** | **`24 / 24`** | **16** | **0** | **8** | **0** | **`100.0%`** | **`100.0%`** | **`8 / 8` (`0` unsafe green fallbacks)** |

### Key Synthetic Findings & Boundary Notes
1. **Why `anchor.updated` fails in both directions**:
   - Produces **false positives** (`S02`, `S03`, `S04`) when out-of-scope activity (assignee changes, sprint labels, comments, or informational `Relates` links) bumps the anchor issue's `updated` timestamp.
   - Produces **false negatives** (`S12`, `S13`, `S14`, `S17`, `S18`, `S22`) when a *linked blocking dependency* reopens from `Done` to `Open`, changes its schema specification, or becomes unreadable (`403`/`404`) — because Jira does not update the anchor issue's `updated` timestamp when a separate linked issue changes or loses permissions.
2. **Scope of Claim**: These figures measure adherence to the scoped deterministic specification on synthetic fixtures only. They do **not** prove semantic equivalence of natural-language edits or claim real-world developer productivity percentages.
