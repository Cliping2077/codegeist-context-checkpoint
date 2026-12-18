# Technical Scope & Known Limitations (`docs/LIMITATIONS.md`)

**Current release.** Shared capture needs Browse Projects and Edit Issues. Replacing or deleting a shared baseline also requires its creator or a project administrator in the issue panel. Older captures with dependencies may need review after direction-aware hashing. The byline checks access when expanded. Only the Jira validator evaluates the full set of team slots. A single-slot result leaves that decision open. Offline checks validate unsigned receipt structure and freshness. Use live MCP verification to compare against a stored baseline. Changes reverted before a recheck may go undetected.


Context Checkpoint prioritizes **determinism, zero plaintext storage, multiplayer fail-closed permission safety, and zero runtime LLM cost**. Key architectural boundaries:

1. **Structural & Syntactic Fingerprints, Not Natural-Language Semantic Equivalence**
   - Comparisons use canonical JSON (Unicode NFC, LF line endings, sorted object keys) + structural ADF section/facet profiling hashed with SHA-256.
   - Any edit inside a monitored field, ADF section (including headings nested inside Confluence multi-column `layoutSection`/`layoutColumn`, `expand`, `panel`, or `blockquote` blocks), checklist, code block, blocking dependency regression, or linked Confluence page version triggers `REVIEW_REQUIRED`. Conversely, `UNCHANGED` proves fingerprint equality across the monitored scope—not code correctness or deployment safety.

2. **Explicitly Scoped Jira & Confluence Signals**
   - **Monitored**: Anchor `summary`, `description` (structural ADF decomposition up to 128 sections), optional parent work item (`summary`, `status`), up to **100** direct subtasks (`summary`, `status`), up to **25** direct `Blocks` (`blocks` / `is blocked by`) Jira dependencies (`summary`, `description`, `status` with forward inbound completion awareness), and up to **25** linked same-site Confluence Cloud pages (`title`, `status`, `version.number`, structural ADF body up to 4 MiB) discovered via Jira Remote Links, ADF Smart Links, Custom Confluence Domains, or `/wiki/x/<tinyId>` TinyLinks (automatically ignoring external third-party Confluence domains).
   - **Excluded by design**: Comments, attachments, `assignee`, `labels`, `priority`, `issue.updated` timestamps, custom fields outside `description`, multi-hop transitive links, and non-blocking link types (`Relates`, `Cloners`, `Duplicate`).

3. **Bounded Fan-Out, Payload Size & Concurrency**
   - Direct blocking Jira dependencies (`<= 25`), subtasks (`<= 100`), linked Confluence pages (`<= 25`), named baseline slots per issue (`<= 5`), Project Radar tracked items (`<= 50`), and KVS payload size (`< 200 KiB`) are bounded with `<= 3` concurrent API calls, 8s per-request timeouts, and 1x bounded retry on `429/5xx` (including `/remotelink`). Overflowing caps or transient/auth errors fails closed to `CANNOT_VERIFY`.

4. **Non-Atomic Cross-Resource Reads (Mitigated TOCTOU Window)**
   - Jira and Confluence REST APIs do not support distributed multi-document read transactions. Whenever secondary Jira or Confluence HTTP calls run after the initial anchor read, Context Checkpoint re-reads the anchor issue and remote links at completion and returns `CANNOT_VERIFY` (`CONCURRENT_MODIFICATION`) if the anchor signature mutated mid-flight.

5. **Hybrid Team-Shared & Personal Slot Model with Zero Stored Historical Prose**
   - Personal draft slots (`default`, `personal-*`) are isolated per `(installScope, accountId)`, whereas workflow slots (`coding-agent`, `pre-pr`, `qa-handoff`, custom team slots) are shared per `(installScope, anchorId, slot)` so engineers, PMs on Confluence, tech leads clicking workflow transitions, and PR reviewers share one cryptographic baseline—always re-verified live under the active caller's `api.asUser()` permissions (redacting restricted titles/keys on `403`).
   - Because raw historical prose is never stored in Forge KVS, section diffs pinpoint *which live heading section or facet* changed alongside live `api.asUser()` excerpts (`driftedLiveContext`) and short SHA-256 digests rather than storing historical line-by-line plaintext diffs.
   - Checkpoints expire 30 days after `capturedAt` on read (`EXPIRED_BASELINE`) and require issue-panel review for shared replacement.

6. **Offline Structural/Claim Verification vs Live Forge KVS Baseline Verification**
   - `node cli/verify-receipt.mjs` verifies the embedded binary SHA-256 Merkle tree, all leaf inclusion proofs, `claimCommitment` (`issueKey`, `slot`, `status`, `checkpointAt`, `checkedAt`), and receipt freshness window 100% offline with zero Jira credentials in CI.
   - Because an unkeyed offline SHA-256 receipt carries no private asymmetric key, confirming that a receipt matches an approved baseline *currently registered in Forge KVS* (preventing an unapproved agent from self-minting a fresh receipt over drifted state) is enforced server-side by the `verify-handoff-receipt` MCP tool and the `jira:workflowValidator` transition gate.
