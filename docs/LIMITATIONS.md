# Technical Scope & Known Limitations (`docs/LIMITATIONS.md`)

Context Checkpoint intentionally trades breadth for **determinism, zero data leakage, and zero LLM cost**. Users and judges should be aware of the following explicit boundaries:

1. **Syntactic Fingerprints, Not Semantic Equivalence**
   - Comparisons use canonicalized JSON (Unicode NFC, LF line endings, sorted object keys) hashed with SHA-256.
   - Fixing a typo or changing ADF formatting (such as bolding text or updating a link URL) inside `summary` or `description` will trigger `REVIEW_REQUIRED`. Conversely, `UNCHANGED` only proves that the selected readable fields have the same canonical SHA-256 fingerprint — it never guarantees that generated code is correct or safe to deploy.

2. **Explicitly Scoped Jira Fields**
   - Included: Anchor `summary`, `description`, direct `Blocks` (`blocks` / `is blocked by`) link set, and each readable direct blocking issue's `summary`, `description`, and `status` ID.
   - Excluded by design: Comments, attachments, custom fields outside `description`, `assignee`, `labels`, `priority`, `updated` timestamps, transitive (multi-hop) dependencies, and non-blocking link types (e.g., `Relates`, `Cloners`, `Duplicate`).

3. **Direct Dependency Cap (`<= 10`)**
   - To keep interactive checks fast and well within Jira REST rate limits (bounded concurrency `<= 3`, 8s timeout), checkpoints support up to **10** direct blocking dependencies per issue. Issues exceeding 10 direct blocking links fail closed to `CANNOT_VERIFY` (`DEPENDENCY_LIMIT_EXCEEDED`).

4. **Non-Atomic Multi-Issue Reads (Residual TOCTOU Window)**
   - Jira Cloud REST APIs do not provide cross-issue transactional snapshots. Context Checkpoint mitigates mid-read races by re-reading the anchor issue at the end of every capture/check and returning `CANNOT_VERIFY` (`CONCURRENT_MODIFICATION`) if the anchor changed in flight, and any result applies strictly to the recorded `checkedAt` server timestamp.

5. **Personal Per-User Checkpoints & 30-Day Read-Time Expiration**
   - Checkpoints are private to the capturing Atlassian `accountId` within an installation (`cloudId` / `installContext`) so one user can never probe or infer restricted dependencies captured by another user.
   - Historical raw text is never stored; therefore, the UI highlights *which* fields changed and displays current live values (when readable) alongside short SHA-256 fingerprints rather than a line-by-line historical text diff.
   - Baselines expire 30 days after `capturedAt` on read (`EXPIRED_BASELINE`) and require explicit user confirmation to replace or delete. Background scheduled purging is not enabled unless separately configured.

6. **Rovo MCP External Client Preview Constraints**
   - The `rovo:mcp` module (`check-context-checkpoint`) runs read-only under the caller's Atlassian identity. Primary verification targets **Rovo Studio** within an authorized Jira Cloud site; external third-party MCP desktop clients depend on Atlassian's preview OAuth consent support and site administrator settings.
