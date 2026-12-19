# Verify a receipt across a process boundary

Use Node 24 in this directory. Run `npm ci --ignore-scripts` then `npm test`. After dependencies are installed the exercise runs locally. No credentials or setup in Jira are needed.

Each test starts a fresh server process. Alice captures a shared checkpoint in a fixture. An SDK client uses MCP over stdio to check the slot, request a receipt as Bob and send the full Markdown to the verifier. The harness changes one condition immediately before verification.

| Condition at verification | Expected verdict | Verified |
| --- | --- | --- |
| Bob has the original evidence | LIVE_BASELINE_MATCHED | true |
| Only the linked page advances from version 3 to 4 | STALE_AGAINST_LIVE_GRAPH | false |
| The reader switches to Eve, who cannot access the issue | CANNOT_VERIFY_LIVE_GRAPH | false |
| Jira remote links return 403 for Bob | CANNOT_VERIFY_LIVE_GRAPH | false |

The transport and app handlers run in full. The wrapper exposes just three reads and uses synthetic identities, responses and storage. The fixture fixes the caller outside the tool arguments. The client cannot select a user by passing an account ID. The workflow is not evaluated. For a live test, use [the production setup](../../docs/INSTALL.md).
