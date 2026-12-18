# Can one reviewer clear a second reviewer’s outstanding check?

Run the following from the repository root with Node 24. No installation, account or network access is required.

```sh
node examples/handoff.mjs
```

The sample invokes the app’s MCP handlers, checkpoint service and workflow validator. The fixture supplies three synthetic users, Jira and Confluence responses, edit permissions and in-memory storage. The approval steps call the service used by the issue panel. This exercise covers application logic only. A live Forge installation, OAuth client, UI and simultaneous writes require separate checks.

## Watch the same receipt fail and recover

Alice owns `coding-agent`. Bob owns `pre-pr`. Both track one issue and a linked page. The exercise changes only the page version from 3 to 4 to 5.

| Moment | What to look for |
|---|---|
| Alice opens the replacement prompt at v4, then v5 arrives | `RECHECK` preserves the original capture. The agent, a different editor and an owner who lost edit access cannot replace it. |
| Alice regains access and accepts v5 | Her slot returns `UNCHANGED` and leaves the workflow verdict `NOT_EVALUATED`. The new receipt fails with `ACTIVE_TEAM_LOCK_DRIFTED` because `pre-pr` still tracks v3. The transition fails. |
| Bob also accepts v5 | The same new receipt now passes. The original receipt stays stale. The transition succeeds even though Alice’s private draft still needs review. |
| Eve lacks issue access | The byline service returns no linked items. Receipt verification and transition both fail. |
| Bob encounters a 403 on remote links | The check cannot verify the receipt. After access returns, a pending summary edit still blocks transition. A separate attempt without that edit passes. |

The script exits with an error if an assertion fails. A successful run reports ten stages. Append `--json` to print the observed results for automation. Receipts are unsigned. Verification here compares them with stored and current state in the simulation.
