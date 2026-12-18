# Installation & Judge Testing Guide (`docs/INSTALL.md`)

**Current release.** Shared capture needs Browse Projects and Edit Issues. Replacing or deleting a shared baseline also requires its creator or a project administrator in the issue panel. Older captures with dependencies may need review after direction-aware hashing. The byline checks access when expanded. Only the Jira validator evaluates the full set of team slots. A single-slot result leaves that decision open. Offline checks validate unsigned receipt structure and freshness. Use live MCP verification to compare against a stored baseline. Changes reverted before a recheck may go undetected.


**Context Checkpoint** is an **8-module, cross-product Atlassian Forge app** for **Jira Cloud**, **Confluence Cloud** (optional cross-product integration), **Jira Workflow Validators (`jira:workflowValidator`)**, **Live Product Event Triggers (`trigger`)**, **Atlassian MCP (`rovo:mcp` — 5 tools)**, **Rovo Skills (`rovo:skill`)**, and **Rovo Agents (`rovo:agent`)**. It executes 100% on Forge-hosted compute and storage (`Runs on Atlassian` eligible) with zero external egress and zero runtime LLM cost.

---

## 1. For Hackathon Judges (1-Click Production Installation Link)

1. Open the production installation link provided on Devpost:
   `https://developer.atlassian.com/console/install/66607ee2-c51e-4fe6-8624-8173eb44f9ef?signature=AYABeB3wYSXzeGle5DpSk%2BrxKhcAAAADAAdhd3Mta21zAEthcm46YXdzOmttczp1cy13ZXN0LTI6NzA5NTg3ODM1MjQzOmtleS83MDVlZDY3MC1mNTdjLTQxYjUtOWY5Yi1lM2YyZGNjMTQ2ZTcAuAECAQB4CxqLTo9l4lqXuFjNim1xJM%2Bp%2F3TVP9xHS2BrU5DRRucBwcxVM6oMk1oz0OGOKcNm%2FAAAAH4wfAYJKoZIhvcNAQcGoG8wbQIBADBoBgkqhkiG9w0BBwEwHgYJYIZIAWUDBAEuMBEEDOV%2FO2UJEDGjHyhzfgIBEIA79QnbMyVA2W3KJYvfwpntNrAKWs3DegkGub5yCQpyd2kVXS7UaRyR4jo1xgzLA%2FInxfoXbgsCUPqazf8AB2F3cy1rbXMAS2Fybjphd3M6a21zOmV1LXdlc3QtMTo3MDk1ODc4MzUyNDM6a2V5LzQ2MzBjZTZiLTAwYzMtNGRlMi04NzdiLTYyN2UyMDYwZTVjYwC4AQICAHi9bVMAkme4qVQX1fQHo6ePw3H40A7cGfz7yrmSfBWMXgFzit8dbBVstw%2Fffy%2FNaf1XAAAAfjB8BgkqhkiG9w0BBwagbzBtAgEAMGgGCSqGSIb3DQEHATAeBglghkgBZQMEAS4wEQQMIYAB%2FW85yD9c7Dv1AgEQgDsnyTO1oHv%2FLVFRq5z9zCbgyvZzqVB6OWK1PhYbSmeHNPCe%2BxKIvPlOJBk0%2Bg1QeRGQDdF61%2FA4OUfcgAAHYXdzLWttcwBLYXJuOmF3czprbXM6dXMtZWFzdC0xOjcwOTU4NzgzNTI0MzprZXkvNmMxMjBiYTAtNGNkNS00OTg1LWI4MmUtNDBhMDQ5NTJjYzU3ALgBAgIAeDYASx0XCjkny4iLV6vz%2BKtEGSGT6kdt0QRpkn6D%2FlVEAbhy25r0MiaS8nXZC%2B5mLt8AAAB%2BMHwGCSqGSIb3DQEHBqBvMG0CAQAwaAYJKoZIhvcNAQcBMB4GCWCGSAFlAwQBLjARBAwn0%2BiRM8HTgfCrUBMCARCAO0DV0trYAaxUP9jfyU8qvPHNzfyl1hCxfb9zBNqexk6ONAHsk4xPkJCII8F1%2FlIlY6W0aLkEJDt3v0ZjAgAAAAAMAAAQAAAAAAAAAAAAAAAAAJYpsxIqmfw0Hy%2BjE3O90vL%2F%2F%2F%2F%2FAAAAAQAAAAAAAAAAAAAAAQAAADJfiaftC1RzOYJP9Ov6K%2FHOURuZOYGmd%2ByVCzpAApEmwhbodauy8AJO4wSOVxpnQ1RGFtDRLIgruT2%2BFMEbp1pzwGk%3D&product=jira&product=confluence`
2. Select your **Jira Cloud test site** (and optionally grant **Confluence** on the same site for bidirectional Confluence Spec Lock Radar & PRD AST tracking). Least-privilege scopes:
   - `read:jira-work` — reads `summary`, `description` (ADF AST), `status`, `parent`, `subtasks`, `issuelinks`, `remotelink`, and active project issues strictly via `api.asUser()`.
   - `read:page:confluence` — reads linked Confluence page metadata (`id`, `title`, `status`, `version.number`) and `atlas_doc_format` structure strictly via `api.asUser()`.
   - `read:confluence-content.summary` — subscribes the Forge `avi:confluence:updated:page` trigger for zero-plaintext SHA-256 mutation pulses.
   - `storage:app` — stores SHA-256 structural fingerprints, team & personal slot records, and numeric reverse indexes in Forge KVS (zero plaintext prose).

---

## 2. Two Ways for Judges to Test (30 Seconds or Full Live E2E)

### Option A — Instant 30-Second Empty-Site Interactive Tour (Zero Setup Required)
1. Open **any** Jira issue -> open the **Context Checkpoint** panel -> click **30s interactive tour** (`Synthetic Sandbox · Zero Jira writes`).
2. Step interactively through **`1. Pin v3`** (`Unchanged`) -> **`2. Spec v4 Drift`** (`Review required`, with one-click **`Copy Recovery Delta`**) -> **`3. 403 Fail-Closed`** (`Cannot verify`).
3. Open the **`Proof & CI`** tab -> click **Verify Merkle proof** and **Simulate 1-byte tamper** to run live FIPS 180-4 SHA-256 Merkle inclusion proof verification directly in the browser.

### Option B — Full Live Multiplayer & Cross-Product Walkthrough
1. **Issue Cockpit & Team Slot Capture (`jira:issuePanel`)**
   - Create `PROJ-1` (`Done`) and `PROJ-2` (`is blocked by PROJ-1`), and paste a Confluence page URL (including `/wiki/spaces/...` or `/wiki/x/...` TinyLink) into `PROJ-2`'s description.
   - Open **Context Checkpoint** on `PROJ-2`, select team slot **`coding-agent`**, and click **Capture checkpoint** (`Unchanged`, Receipt `CCP-V3-...`).
2. **Bidirectional Confluence Byline & Zero-Click Auto-Sync (`confluence:contentBylineItem` + `trigger`)**
   - Open the linked Confluence page: observe **`Context Checkpoint · 1 Agent Lock`** directly under the page title (visible across teammates!).
   - Edit any heading section (including inside multi-column layouts or expand blocks) and publish a new version -> the Confluence byline flips to **`1 Lock (1 Drift!)`**, and switching back to your Jira tab automatically syncs `PROJ-2` to **`Review required` (`Live event synced`)** with zero clicks.
3. **Workflow Transition Gate (`jira:workflowValidator`) & Project Context Drift Radar (`jira:projectPage`)**
   - Attach **Context Checkpoint Drift Gate** to any Jira workflow transition: drifted or unverified work items are physically blocked (`Transition failed`), while forward inbound blocker completions (`In Progress -> Done`) pass smoothly.
   - Open **Context Drift Radar** in the Jira Project sidebar to sweep active team & personal checkpoints in parallel, batch-lock untracked open issues, and copy the Sprint Readiness report.
4. **Rovo Sentinel Agent (`rovo:agent`), Rovo Skill (`rovo:skill`) & 5-Tool MCP Server (`rovo:mcp`)**
   - Connect Claude Code / Cursor (`https://mcp.atlassian.com/v2/mcp`) or open Rovo **Context Sentinel** to invoke `capture-context-checkpoint`, `check-context-checkpoint` (returning 1-roundtrip `recoveryDeltaBrief` & `driftedLiveContext`), `list-project-checkpoints`, `get-handoff-receipt`, and `verify-handoff-receipt`.

---

## 3. Deploying from Source

```bash
npm install
npm run build:ui
npm run lint:manifest
npm test
npm run benchmark

forge login
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira
# Optional if Confluence exists on the same site:
forge install --site <your-site>.atlassian.net --product confluence
```
