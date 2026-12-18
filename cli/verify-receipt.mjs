#!/usr/bin/env node
// Standalone Zero-Dependency Cryptographic Receipt Verifier for Git Pre-Push Hooks,
// GitHub Actions, and Bitbucket Pipelines:
//   node cli/verify-receipt.mjs [--file] <pr-body.md> [--issue PROJ-123] [--slot default] [--max-age-minutes 240] [--json]
// Verifies embedded `ccp-receipt-v3` SHA-256 Merkle trees & inclusion proofs 100% offline
// without requiring Jira API credentials or external network egress in CI.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  computeMerkleTree,
  computeReceiptClaimCommitment,
  verifyMerkleProof,
} from '../src/core/receipt.mjs';

const RECEIPT_REGEX = /<!--\s*context-checkpoint-receipt-v3:\s*(\{[\s\S]*?\})\s*-->/;
const RECEIPT_GLOBAL_REGEX = /<!--\s*context-checkpoint-receipt-v3:\s*(\{[\s\S]*?\})\s*-->/g;

export function verifyReceiptMarkdown(
  markdownText,
  { maxAgeMinutes = 240, nowMs = Date.now(), expectedIssueKey = null, expectedSlot = null } = {}
) {
  if (typeof markdownText !== 'string' || !markdownText.trim()) {
    return { ok: false, code: 'EMPTY_INPUT', reason: 'Input text is empty.' };
  }

  const allMatches = [...markdownText.matchAll(RECEIPT_GLOBAL_REGEX)];
  if (allMatches.length === 0) {
    return {
      ok: false,
      code: 'MISSING_RECEIPT_ENVELOPE',
      reason: 'No context-checkpoint-receipt-v3 envelope found in PR description or commit body.',
    };
  }
  if (allMatches.length > 1) {
    return {
      ok: false,
      code: 'MULTIPLE_RECEIPT_ENVELOPES',
      reason: 'Ambiguous input: multiple context-checkpoint-receipt-v3 envelopes found in PR body.',
    };
  }
  const match = allMatches[0];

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

  if (expectedIssueKey !== null && expectedIssueKey !== undefined) {
    if (typeof expectedIssueKey !== 'string' || !expectedIssueKey.trim()) {
      return {
        ok: false,
        code: 'INVALID_EXPECTED_ISSUE',
        reason: 'Expected --issue flag cannot be empty when provided.',
      };
    }
    if (String(env.issueKey || '').trim().toUpperCase() !== expectedIssueKey.trim().toUpperCase()) {
      return {
        ok: false,
        code: 'ISSUE_KEY_MISMATCH',
        reason: `Receipt belongs to issue "${env.issueKey}" instead of expected "${expectedIssueKey.trim().toUpperCase()}" (replay prevented).`,
        issueKey: env.issueKey,
        slot: env.slot,
      };
    }
  }

  if (expectedSlot !== null && expectedSlot !== undefined) {
    if (typeof expectedSlot !== 'string' || !expectedSlot.trim()) {
      return {
        ok: false,
        code: 'INVALID_EXPECTED_SLOT',
        reason: 'Expected --slot flag cannot be empty when provided.',
      };
    }
    if (String(env.slot || '').trim().toLowerCase() !== expectedSlot.trim().toLowerCase()) {
      return {
        ok: false,
        code: 'SLOT_MISMATCH',
        reason: `Receipt belongs to slot "${env.slot}" instead of expected "${expectedSlot.trim().toLowerCase()}".`,
        issueKey: env.issueKey,
        slot: env.slot,
      };
    }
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
    !env.leaves.every((lf) => typeof lf === 'string' && lf.trim().length > 0) ||
    !Array.isArray(env.proofs) ||
    env.proofs.length !== env.leaves.length
  ) {
    return {
      ok: false,
      code: 'MISSING_MERKLE_LEAVES',
      reason: 'Receipt is missing valid Merkle leaf strings or inclusion proofs.',
    };
  }

  // Prevent CVE-2012-2459 odd-leaf duplication second-preimage / leaf-count malleability
  if (new Set(env.leaves).size !== env.leaves.length) {
    return {
      ok: false,
      code: 'DUPLICATE_MERKLE_LEAVES',
      reason: 'Duplicate Merkle leaves detected in receipt (odd-leaf duplication malleability blocked).',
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

  // Verify every single leaf's Merkle inclusion proof (including exact depth & index parity)
  for (let i = 0; i < env.leaves.length; i++) {
    if (
      !verifyMerkleProof(env.leaves[i], env.proofs[i], env.liveMerkleRoot, {
        leafIndex: i,
        totalLeaves: env.leaves.length,
      })
    ) {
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

  const expectedClaimCommitment = computeReceiptClaimCommitment({
    issueKey: env.issueKey,
    slot: env.slot,
    status: env.status,
    checkpointAt: env.checkpointAt || null,
    checkedAt: env.checkedAt || null,
    baselineMerkleRoot: env.baselineMerkleRoot || null,
    liveMerkleRoot: env.liveMerkleRoot || null,
    leaves: env.leaves,
  });
  if (!env.claimCommitment || env.claimCommitment !== expectedClaimCommitment) {
    return {
      ok: false,
      code: 'TAMPERED_CLAIM_BINDING',
      reason:
        'Receipt envelope metadata (issueKey, slot, status, or timestamps) does not match cryptographic claim commitment.',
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

  if (checkedMs > nowMs + 5 * 60_000) {
    return {
      ok: false,
      code: 'FUTURE_TIMESTAMP_INVALID',
      reason: 'Receipt checkedAt timestamp is in the future beyond 5-minute clock-skew tolerance.',
    };
  }

  if (!Number.isFinite(maxAgeMinutes) || maxAgeMinutes < 0) {
    return {
      ok: false,
      code: 'INVALID_MAX_AGE',
      reason: 'maxAgeMinutes must be a non-negative finite number.',
    };
  }

  if (maxAgeMinutes > 0) {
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
    leaves: [...env.leaves],
    checkedAt: env.checkedAt,
  };
}

export function parseVerifyCliArgs(args = []) {
  let filePath = null;
  let maxAgeMinutes = 240;
  let expectedIssueKey = null;
  let expectedSlot = null;
  let jsonOutput = false;
  let argError = null;

  // Normalize POSIX `--flag=value` / `-f=value` tokens so `--issue=PROJ-123` works and never fails open
  const normalizedArgs = [];
  for (const raw of Array.isArray(args) ? args : []) {
    const token = String(raw ?? '');
    if (token.startsWith('--') && token.includes('=')) {
      const eqIdx = token.indexOf('=');
      normalizedArgs.push(token.slice(0, eqIdx), token.slice(eqIdx + 1));
    } else if (token.startsWith('-f=')) {
      normalizedArgs.push('-f', token.slice(3));
    } else {
      normalizedArgs.push(token);
    }
  }

  const takeValue = (flag, idx) => {
    const val = normalizedArgs[idx + 1];
    if (
      val === undefined ||
      typeof val !== 'string' ||
      !val.trim() ||
      val.trim().startsWith('-')
    ) {
      if (!argError) {
        argError = {
          code: 'INVALID_CLI_ARGUMENT',
          reason: `CLI flag "${flag}" requires a non-empty value.`,
        };
      }
      return null;
    }
    return val;
  };

  for (let i = 0; i < normalizedArgs.length; i++) {
    const arg = normalizedArgs[i];
    if (arg === '--json') {
      jsonOutput = true;
    } else if (arg === '--file' || arg === '-f') {
      const v = takeValue(arg, i);
      if (v !== null) {
        filePath = v;
        i++;
      }
    } else if (arg === '--max-age-minutes') {
      const v = takeValue(arg, i);
      if (v !== null) {
        i++;
        const parsedNum = Number(v);
        if (!Number.isFinite(parsedNum) || parsedNum < 0) {
          if (!argError) {
            argError = {
              code: 'INVALID_CLI_ARGUMENT',
              reason: 'CLI flag "--max-age-minutes" must be a non-negative finite number.',
            };
          }
          maxAgeMinutes = Number.NaN;
        } else {
          maxAgeMinutes = parsedNum;
        }
      } else {
        maxAgeMinutes = Number.NaN;
      }
    } else if (arg === '--issue') {
      const v = takeValue(arg, i);
      if (v !== null) {
        expectedIssueKey = v;
        i++;
      }
    } else if (arg === '--slot') {
      const v = takeValue(arg, i);
      if (v !== null) {
        expectedSlot = v;
        i++;
      }
    } else if (arg.startsWith('-')) {
      if (!argError) {
        argError = {
          code: 'INVALID_CLI_ARGUMENT',
          reason: `Unknown CLI flag "${arg}". Supported flags: --file (-f), --issue, --slot, --max-age-minutes, --json.`,
        };
      }
    } else if (!filePath && arg.trim()) {
      filePath = arg;
    } else {
      if (!argError) {
        argError = {
          code: 'INVALID_CLI_ARGUMENT',
          reason: `Unexpected extra positional argument "${arg}".`,
        };
      }
    }
  }

  return {
    filePath,
    maxAgeMinutes,
    expectedIssueKey,
    expectedSlot,
    jsonOutput,
    argError,
  };
}

const isDirectCliEntry =
  Boolean(process.argv[1]) &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isDirectCliEntry) {
  const parsed = parseVerifyCliArgs(process.argv.slice(2));
  if (parsed.argError) {
    if (parsed.jsonOutput) {
      console.log(JSON.stringify({ ok: false, ...parsed.argError }));
    } else {
      console.error(`[Context Checkpoint CI Gate FAILED] ${parsed.argError.code}: ${parsed.argError.reason}`);
    }
    process.exit(1);
  }

  let text = '';
  try {
    text = parsed.filePath
      ? fs.readFileSync(parsed.filePath, 'utf8')
      : fs.readFileSync(0, 'utf8');
  } catch (err) {
    const readErr = {
      ok: false,
      code: 'FILE_READ_ERROR',
      reason: `Unable to read receipt input${parsed.filePath ? ` "${parsed.filePath}"` : ''}: ${err?.message || 'read failed'}`,
    };
    if (parsed.jsonOutput) {
      console.log(JSON.stringify(readErr));
    } else {
      console.error(`[Context Checkpoint CI Gate FAILED] ${readErr.code}: ${readErr.reason}`);
    }
    process.exit(1);
  }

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
