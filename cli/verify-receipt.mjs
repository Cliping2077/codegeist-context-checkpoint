#!/usr/bin/env node
// Standalone Zero-Dependency Cryptographic Receipt Verifier for Git Pre-Push Hooks,
// GitHub Actions, and Bitbucket Pipelines:
//   node cli/verify-receipt.mjs [--file] <pr-body.md> [--issue PROJ-123] [--slot default] [--max-age-minutes 240] [--json]
// Verifies embedded `ccp-receipt-v3` SHA-256 Merkle trees & inclusion proofs 100% offline
// without requiring Jira API credentials or external network egress in CI.
import fs from 'node:fs';
import { computeMerkleTree, verifyMerkleProof } from '../src/core/receipt.mjs';

const RECEIPT_REGEX = /<!--\s*context-checkpoint-receipt-v3:\s*(\{[\s\S]*?\})\s*-->/;

export function verifyReceiptMarkdown(
  markdownText,
  { maxAgeMinutes = 240, nowMs = Date.now(), expectedIssueKey = null, expectedSlot = null } = {}
) {
  if (typeof markdownText !== 'string' || !markdownText.trim()) {
    return { ok: false, code: 'EMPTY_INPUT', reason: 'Input text is empty.' };
  }

  const match = markdownText.match(RECEIPT_REGEX);
  if (!match) {
    return {
      ok: false,
      code: 'MISSING_RECEIPT_ENVELOPE',
      reason: 'No context-checkpoint-receipt-v3 envelope found in PR description or commit body.',
    };
  }

  let env;
  try {
    env = JSON.parse(match[1]);
  } catch {
    return {
      ok: false,
      code: 'MALFORMED_RECEIPT_JSON',
      reason: 'Receipt JSON envelope is malformed.',
    };
  }

  if (!env || env.schema !== 'ccp-receipt-v3') {
    return { ok: false, code: 'UNSUPPORTED_SCHEMA', reason: 'Unsupported receipt schema version.' };
  }

  if (
    typeof expectedIssueKey === 'string' &&
    expectedIssueKey.trim() &&
    String(env.issueKey || '').trim().toUpperCase() !== expectedIssueKey.trim().toUpperCase()
  ) {
    return {
      ok: false,
      code: 'ISSUE_KEY_MISMATCH',
      reason: `Receipt belongs to issue "${env.issueKey}" instead of expected "${expectedIssueKey.trim().toUpperCase()}" (replay prevented).`,
      issueKey: env.issueKey,
      slot: env.slot,
    };
  }

  if (
    typeof expectedSlot === 'string' &&
    expectedSlot.trim() &&
    String(env.slot || '').trim().toLowerCase() !== expectedSlot.trim().toLowerCase()
  ) {
    return {
      ok: false,
      code: 'SLOT_MISMATCH',
      reason: `Receipt belongs to slot "${env.slot}" instead of expected "${expectedSlot.trim().toLowerCase()}".`,
      issueKey: env.issueKey,
      slot: env.slot,
    };
  }

  if (env.status !== 'UNCHANGED') {
    return {
      ok: false,
      code: 'CONTEXT_NOT_FRESH',
      reason: `Receipt status is "${env.status}" (must be "UNCHANGED" to pass CI gate).`,
      issueKey: env.issueKey,
      slot: env.slot,
    };
  }

  if (
    typeof env.baselineMerkleRoot !== 'string' ||
    !/^[a-f0-9]{64}$/.test(env.baselineMerkleRoot) ||
    env.baselineMerkleRoot !== env.liveMerkleRoot
  ) {
    return {
      ok: false,
      code: 'MERKLE_ROOT_MISMATCH',
      reason: 'Baseline Merkle root does not match live verified Merkle root.',
    };
  }

  if (
    !Array.isArray(env.leaves) ||
    env.leaves.length === 0 ||
    !Array.isArray(env.proofs) ||
    env.proofs.length !== env.leaves.length
  ) {
    return {
      ok: false,
      code: 'MISSING_MERKLE_LEAVES',
      reason: 'Receipt is missing Merkle leaf hashes or inclusion proofs.',
    };
  }

  // Recompute binary SHA-256 Merkle root independently from leaves
  const recomputed = computeMerkleTree(env.leaves);
  if (recomputed.root !== env.liveMerkleRoot) {
    return {
      ok: false,
      code: 'TAMPERED_MERKLE_TREE',
      reason:
        'Recomputed SHA-256 Merkle root does not match declared receipt root (tampering detected).',
    };
  }

  // Verify every single leaf's Merkle inclusion proof
  for (let i = 0; i < env.leaves.length; i++) {
    if (!verifyMerkleProof(env.leaves[i], env.proofs[i], env.liveMerkleRoot)) {
      return {
        ok: false,
        code: 'INVALID_INCLUSION_PROOF',
        reason: `Merkle inclusion proof failed at leaf index ${i}.`,
      };
    }
  }

  const expectedReceiptId = `CCP-V3-${recomputed.root.slice(0, 12).toUpperCase()}`;
  if (env.receiptId !== expectedReceiptId) {
    return {
      ok: false,
      code: 'TAMPERED_RECEIPT_ID',
      reason: `Receipt ID "${env.receiptId}" does not match Merkle root prefix "${expectedReceiptId}".`,
    };
  }

  const checkedMs = Date.parse(env.checkedAt || '');
  if (!Number.isFinite(checkedMs)) {
    return {
      ok: false,
      code: 'INVALID_TIMESTAMP',
      reason: 'Invalid checkedAt timestamp in receipt.',
    };
  }

  if (Number.isFinite(maxAgeMinutes) && maxAgeMinutes > 0) {
    const ageMinutes = (nowMs - checkedMs) / 60_000;
    if (ageMinutes > maxAgeMinutes) {
      return {
        ok: false,
        code: 'STALE_RECEIPT_AGE',
        reason: `Verification receipt is ${Math.round(ageMinutes)} minutes old (exceeds max allowed ${maxAgeMinutes} minutes). Re-run check-context-checkpoint.`,
      };
    }
  }

  return {
    ok: true,
    code: 'VERIFIED',
    issueKey: env.issueKey,
    slot: env.slot,
    receiptId: env.receiptId,
    merkleRoot: env.liveMerkleRoot,
    leafCount: env.leaves.length,
    checkedAt: env.checkedAt,
  };
}

export function parseVerifyCliArgs(args = []) {
  let filePath = null;
  let maxAgeMinutes = 240;
  let expectedIssueKey = null;
  let expectedSlot = null;
  let jsonOutput = false;

  for (let i = 0; i < args.length; i++) {
    const arg = args[i];
    if ((arg === '--file' || arg === '-f') && args[i + 1]) {
      filePath = args[++i];
    } else if (arg === '--max-age-minutes' && args[i + 1]) {
      maxAgeMinutes = Number(args[++i]);
    } else if (arg === '--issue' && args[i + 1]) {
      expectedIssueKey = args[++i];
    } else if (arg === '--slot' && args[i + 1]) {
      expectedSlot = args[++i];
    } else if (arg === '--json') {
      jsonOutput = true;
    } else if (!arg.startsWith('--') && !filePath) {
      filePath = arg;
    }
  }

  return {
    filePath,
    maxAgeMinutes,
    expectedIssueKey,
    expectedSlot,
    jsonOutput,
  };
}

if (process.argv[1]?.endsWith('verify-receipt.mjs')) {
  const parsed = parseVerifyCliArgs(process.argv.slice(2));
  const text = parsed.filePath
    ? fs.readFileSync(parsed.filePath, 'utf8')
    : fs.readFileSync(0, 'utf8');

  const res = verifyReceiptMarkdown(text, {
    maxAgeMinutes: parsed.maxAgeMinutes,
    expectedIssueKey: parsed.expectedIssueKey,
    expectedSlot: parsed.expectedSlot,
  });

  if (parsed.jsonOutput) {
    console.log(JSON.stringify(res));
    process.exit(res.ok ? 0 : 1);
  }

  if (!res.ok) {
    console.error(`[Context Checkpoint CI Gate FAILED] ${res.code}: ${res.reason}`);
    process.exit(1);
  }
  console.log(
    `[Context Checkpoint CI Gate PASSED] ${res.issueKey} (slot=${res.slot}) · Receipt ${res.receiptId} · ${res.leafCount} Merkle leaves verified.`
  );
}
