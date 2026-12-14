# Installation & Judge Testing Guide — v2.0 (`docs/INSTALL.md`)

**Context Checkpoint v2.0** is a 4-module, cross-product Atlassian Forge app for **Jira Cloud**, **Confluence Cloud** (optional cross-product integration), **Atlassian MCP (`rovo:mcp`)**, and **Rovo Agents (`rovo:agent`)**. It executes 100% on Forge-hosted compute and storage with zero external egress and zero paid LLM dependencies.

---

## 1. For Hackathon Judges (Installing via Distribution Link)

1. Open the production installation link provided in the Devpost submission:
   `[FILL AFTER LIVE DEPLOY: https://developer.atlassian.com/console/install/...]`
2. Select your **Jira Cloud test site** (and optionally grant **Confluence** on the same site if you wish to test cross-product Confluence PRD version tracking). Minimal requested scopes:
   - `read:jira-work` — reads `summary`, `description`, `status`, `issuelinks`, and `remotelink` strictly under the caller's permissions (`asUser()`).
   - `read:page:confluence` — reads lightweight metadata (`id`, `title`, `status`, `version.number`) on Confluence pages linked to the Jira issue strictly via `asUser()`.
   - `storage:app` — stores SHA-256 structural fingerprints, named slot directories, and numeric project radar indexes in Forge KVS (never raw issue prose or Confluence page text).

---

## 2. Recommended 4-Minute Judge Walkthrough

1. **Issue Cockpit & Multi-Slot Capture (`jira:issuePanel`)**
   - Create `PROJ-1` and `PROJ-2` (`Done`), link `PROJ-1 is blocked by PROJ-2`, and optionally paste a Confluence page URL from the same site into `PROJ-1`'s description.
   - Open **Context Checkpoint** on `PROJ-1`, select slot **`coding-agent`**, and click **Capture checkpoint** (`Unchanged`).
   - Switch to the **Topology Graph** tab to view the live SVG dependency & Confluence spec map, and open **Agent Handoff & PR Receipt** to inspect the SHA-256 Merkle Root Receipt (`CCP-V2-...`).
2. **Pinpointing Structural ADF, Blocker & Confluence Drift**
   - Edit a heading section or checklist item in `PROJ-1`'s description, reopen `PROJ-2`, or publish a new edit on the linked Confluence page (`v1 → v2`).
   - Click **Re-check**: confirm status flips to **`Review required`**, pinpointing the exact modified ADF section heading, `PROJ-2 (status changed)`, and Confluence version jump (`v1 → v2`).
3. **Project Context Drift Radar (`jira:projectPage`)**
   - In the Jira Project left sidebar, open **Context Drift Radar** -> click **Sweep & Re-verify All** -> filter by `Review Required` and preview/copy the Markdown Sprint Readiness Report.
4. **Rovo Sentinel Agent (`rovo:agent`) & 4-Tool MCP Server (`rovo:mcp`)**
   - In Rovo Chat or Rovo Studio, invoke **Context Sentinel** (or call `capture-context-checkpoint`, `check-context-checkpoint`, `list-project-checkpoints`, and `get-handoff-receipt` directly) under the same user account and verify identical deterministic output.

---

## 3. Deploying from Source

```bash
npm install
npm run build:ui
npm run lint:manifest
npm test

forge login
forge register "Context Checkpoint"
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira
# Optional if Confluence exists on the same site:
forge install --site <your-site>.atlassian.net --product confluence
```
