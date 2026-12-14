# Technical Scope & Known Limitations — v2.0 (`docs/LIMITATIONS.md`)

Context Checkpoint v2.0 prioritizes **determinism, zero plaintext storage, fail-closed permission safety, and zero runtime LLM cost**. Key architectural boundaries:

1. **Structural & Syntactic Fingerprints, Not Natural-Language Semantic Equivalence**
   - Comparisons use canonical JSON (Unicode NFC, LF line endings, sorted object keys) + structural ADF section/facet profiling hashed with SHA-256.
   - Any edit inside a monitored field, ADF section, checklist, code block, blocking dependency status, or linked Confluence page version triggers `REVIEW_REQUIRED`. Conversely, `UNCHANGED` proves fingerprint equality across the monitored scope—not code correctness or deployment safety.

2. **Explicitly Scoped Jira & Confluence Signals**
   - **Monitored**: Anchor `summary`, `description` (with structural ADF heading/checklist/codeBlock/table/link decomposition, up to 32 sections), up to 10 direct `Blocks` (`blocks` / `is blocked by`) Jira dependencies (`summary`, `description`, `status`), and up to 10 linked same-site Confluence Cloud pages (`title`, `status`, `version.number`) discovered via Jira Remote Links or ADF Smart Links.
   - **Excluded by design**: Comments, attachments, `assignee`, `labels`, `priority`, `issue.updated` timestamps, custom fields outside `description`, multi-hop transitive links, and non-blocking link types (`Relates`, `Cloners`, `Duplicate`).

3. **Bounded Fan-Out & Concurrency**
   - Direct blocking Jira dependencies (`<= 10`), linked Confluence pages (`<= 10`), named baseline slots per issue (`<= 5`), and Project Radar tracked items (`<= 50`) are bounded with `<= 3` concurrent API calls, 8s per-request timeouts, and 1x bounded retry on `429/5xx`. Overflowing caps fails closed to `CANNOT_VERIFY`.

4. **Non-Atomic Cross-Resource Reads (Mitigated TOCTOU Window)**
   - Jira and Confluence REST APIs do not support distributed multi-document read transactions. Every capture and check re-reads the anchor issue and remote links at completion and returns `CANNOT_VERIFY` (`CONCURRENT_MODIFICATION`) if the anchor signature changed mid-flight.

5. **Personal Per-User Isolation & Zero Historical Plaintext**
   - Checkpoints, slot directories, audit logs, and Project Drift Radar indexes are isolated per `(installScope, accountId)` and store zero raw issue summaries, descriptions, or Confluence page titles. Because raw historical text is never stored, section diffs identify *which live heading section or facet* changed alongside short SHA-256 fingerprints rather than rendering historical line diffs.
   - Checkpoints expire 30 days after `capturedAt` on read (`EXPIRED_BASELINE`) and never auto-overwrite without explicit `confirmReplace=true`.
