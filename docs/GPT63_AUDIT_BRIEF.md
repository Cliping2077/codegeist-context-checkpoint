# Independent Reviewer / GPT-6.3 Red-Team Audit Brief (`docs/GPT63_AUDIT_BRIEF.md`)

This brief provides an exact map for an independent engineering/security model (e.g., GPT-6.3 or Codex) to audit **Context Checkpoint v2.0** prior to live Atlassian Cloud production deployment.

---

## 1. Quick Verification Commands
```bash
npm run build:ui        # Bundles Issue Cockpit, Project Drift Radar, and local interactive workbench
npm run lint:manifest   # Runs official @forge/manifest@13.10.0 FullValidationProcessor (must exit 0, 0 errors)
npm test                # Runs 43 automated unit, security ACL, cross-product, SSR CSP, and lint tests
npm run benchmark       # Runs 36-scenario frozen synthetic benchmark (12 UNCHANGED / 12 REVIEW_REQUIRED / 12 CANNOT_VERIFY)
```

---

## 2. Architecture & Module Map (`manifest.yml` -> `src/`)

| Forge Module | Key | Handler (`src/index.js`) | Implementation |
|---|---|---|---|
| `jira:issuePanel` | `context-checkpoint-panel` | `index.panelHandler` | `src/server/resolver.mjs` + `static/issue-panel/src/App.jsx` |
| `jira:projectPage` | `context-drift-radar-page` | `index.projectHandler` | `src/server/projectResolver.mjs` + `static/project-radar/src/ProjectApp.jsx` |
| `rovo:mcp` | `context-checkpoint-mcp` | 4 Action Functions | `src/server/mcp.mjs` (`capture`, `check`, `list-project`, `get-handoff-receipt`) |
| `rovo:agent` | `context-checkpoint-sentinel` | Uses same 4 Actions | Declared in `manifest.yml` with anti-injection deterministic prompt rules |

### Core Pure Modules (`src/core/`)
- `src/core/checkpoint.mjs`: Canonical JSON normalizer (Unicode NFC, LF, sorted keys, `-0 -> 0`, depth <= 64, field <= 256 KiB), SHA-256 fingerprinting, Snapshot v1/v2 validation, 30-day read-time TTL, fail-closed `CANNOT_VERIFY` precedence.
- `src/core/adfAnalyzer.mjs`: Structural ADF & Markdown heading/section/checklist/codeBlock/table/link hash profiler + Confluence Cloud `pageId` extractor. Stores zero raw prose.
- `src/core/receipt.mjs`: Binary SHA-256 Merkle tree, inclusion proofs (`computeMerkleProof` / `verifyMerkleProof`), Agent Handoff Contract & PR Verification Receipt generators.

### Server Adapters & Isolation (`src/server/`)
- `src/server/checkpointStore.mjs`: Hashed <=71-char KVS keys (`cp:v1:...`, `cp:v2:...`, `cps:v2:...`, `cpp:v2:...`) + `ownerHash` verification + 5-slot cap + 15-event ring audit log + zero-plaintext Project Index.
- `src/server/jiraAdapter.mjs`: `api.asUser().requestJira` (`summary,description,status,issuelinks` + `/remotelink`), concurrency <= 3, 8s timeout, 1x retry on 429/5xx, uniform 401/403/404 redaction, missing-link probes, pre/post TOCTOU anchor signature check.
- `src/server/confluenceAdapter.mjs`: `api.asUser().requestConfluence` (`/wiki/api/v2/pages/{id}`), metadata-only (`id, title, status, version.number`), concurrency <= 3, missing-page permission probes, zero calls when no Confluence links exist.
- `src/server/service.mjs`: Unified orchestrator shared across UI, Project Radar, MCP, and Rovo Agent.

---

## 3. Security & Correctness Invariants to Red-Team
1. **No `asApp()` Privilege Escalation**: Confirm `grep -R "asApp" src/` returns zero executable usages.
2. **No Untrusted `accountId` / `anchorId` / `projectKey`**: Confirm `resolver.mjs`, `projectResolver.mjs`, and `mcp.mjs` extract identity exclusively from Forge platform `context` and reject mismatched payload IDs.
3. **Zero Plaintext in KVS**: Confirm `Snapshot v2`, `slotIndex`, `auditLog`, and `projectIndex` store zero raw issue summaries, descriptions, Confluence page titles, issue keys, or raw `accountId`s.
4. **Zero Existence Leakage on Revoked Access (`403`/`404`)**: Confirm unverified missing Jira dependencies, Confluence pages, or restricted project anchors never emit their IDs, keys, titles, or `dependencySetHash`/`confluenceSetHash` diffs.
5. **Strict Default Forge CSP**: Confirm neither `App.jsx` nor `ProjectApp.jsx` emits inline `style=` attributes or `dangerouslySetInnerHTML`.
