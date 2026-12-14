# Installation & Judge Testing Guide (`docs/INSTALL.md`)

**Context Checkpoint** is an Atlassian Forge app for **Jira Cloud** (with an optional read-only **Rovo MCP** tool). It runs 100% on Forge-hosted compute and storage with zero external network egress and zero paid LLM dependencies.

---

## 1. For Hackathon Judges (Installing via Distribution Link)

1. Open the production installation link provided in the Devpost submission:
   `[FILL AFTER LIVE DEPLOY: https://developer.atlassian.com/console/install/...]`
2. Select a **Jira Cloud test site** where you have permission to install Forge apps and review the two minimal scopes requested:
   - `read:jira-work` — reads `summary`, `description`, `status`, and `issuelinks` on the current issue and its direct `Blocks` dependencies strictly under the current user's permissions (`asUser()`).
   - `storage:app` — stores SHA-256 version fingerprints (never raw issue text) in Forge KVS isolated per user and installation.
3. Open any Jira issue on that site (for example, `PROJ-1`) and click **Context Checkpoint** in the Jira issue panel actions bar to open the panel.

---

## 2. Recommended 3-Minute Verification Walkthrough

1. **Initial Empty State (`No checkpoint`)**
   - Create Issue A (`PROJ-1`, summary `"Implement CSV export"`, description `"AC: UTF-8 CSV only"`) and Issue B (`PROJ-2`, status `Done`).
   - Link `PROJ-2` to `PROJ-1` using the standard **Blocks** link type (`PROJ-1 is blocked by PROJ-2`).
   - Open the **Context Checkpoint** panel on `PROJ-1`. Confirm status displays **No checkpoint**.
2. **Capture & Verify (`Unchanged`)**
   - Click **Capture checkpoint**. Confirm status transitions to **Unchanged**, showing `PROJ-1` summary, description fingerprint, and `PROJ-2 (Done)` in the monitored scope table.
   - Change an out-of-scope field on `PROJ-1` (e.g., add a label or change Assignee) and click **Re-check**. Confirm status remains **Unchanged**.
3. **Detect Context Drift (`Review required`)**
   - Edit `PROJ-1`'s description to `"AC: UTF-8 CSV and JSON"` and transition `PROJ-2` from `Done` back to `Open` (or `To Do`).
   - Click **Re-check** on `PROJ-1`. Confirm status becomes **Review required**, highlighting both `Task description (Changed)` and `PROJ-2 (status changed)`.
4. **Explicit Replacement & Deletion**
   - Click **Replace checkpoint** -> confirm replacement in the inline prompt -> verify baseline updates cleanly.
   - Click **Delete** -> confirm deletion -> verify panel returns to **No checkpoint**.
5. **Optional Rovo Studio / MCP Verification (`check-context-checkpoint`)**
   - On a site with Rovo Studio enabled, invoke the `Context Checkpoint MCP` read-only tool `check-context-checkpoint` with `issueKey: "PROJ-1"` under the same user account.
   - Verify the tool returns the exact same deterministic `status`, `changes`, and `reasonCodes` without exposing raw snapshot text.

---

## 3. For Developers (Deploying from Source)

### Prerequisites
- Node.js `22.23.4+` or `24.22.1+` LTS
- Atlassian Forge CLI (`npm install -g @forge/cli`)
- An Atlassian Developer account and free Jira Cloud developer site (`https://go.atlassian.com/cloud-dev`)

### Build, Test & Deploy Commands
```bash
npm install
npm run build:ui
npm run lint:manifest
npm test

forge login
forge register
forge deploy -e development
forge install --site <your-site>.atlassian.net --product jira
```
