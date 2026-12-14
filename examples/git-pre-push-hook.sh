#!/usr/bin/env sh
# Local Git pre-push hook: verifies that the latest commit message or .context-receipt.md
# contains a fresh, cryptographically valid `ccp-receipt-v3` SHA-256 Merkle Verification Receipt.
set -eu

if [ -f ".context-receipt.md" ]; then
  node cli/verify-receipt.mjs .context-receipt.md --max-age-minutes 240
else
  git log -1 --pretty=%B | node cli/verify-receipt.mjs --max-age-minutes 240
fi
