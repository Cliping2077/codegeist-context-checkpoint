// Pure synchronous FIPS 180-4 SHA-256 & ccp-receipt-v3 Merkle Verifier for Browser + Node SSR.
// Matches `src/core/receipt.mjs` (`leaf:v2|` / `node:v2|`) and `cli/verify-receipt.mjs` bit-for-bit,
// with zero Node built-ins, zero external packages, and zero network calls.

const K256 = new Uint32Array([
  0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
  0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
  0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
  0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
  0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
  0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
  0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
  0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
]);

function rotr(x, n) {
  return (x >>> n) | (x << (32 - n));
}

function utf8Bytes(str) {
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(str);
  }
  const out = [];
  for (let i = 0; i < str.length; i++) {
    let c = str.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < str.length) {
      const low = str.charCodeAt(i + 1);
      if (low >= 0xdc00 && low <= 0xdfff) {
        const cp = ((c - 0xd800) << 10) + (low - 0xdc00) + 0x10000;
        out.push(
          0xf0 | (cp >> 18),
          0x80 | ((cp >> 12) & 0x3f),
          0x80 | ((cp >> 6) & 0x3f),
          0x80 | (cp & 0x3f)
        );
        i++;
        continue;
      }
    }
    if (c < 0x80) out.push(c);
    else if (c < 0x800) out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    else out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
  }
  return new Uint8Array(out);
}

export function sha256HexBrowser(input) {
  const msg = utf8Bytes(String(input));
  const bitLen = msg.length * 8;
  const padLen = ((msg.length + 9 + 63) & ~63);
  const buf = new Uint8Array(padLen);
  buf.set(msg);
  buf[msg.length] = 0x80;
  const dv = new DataView(buf.buffer);
  dv.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
  dv.setUint32(padLen - 4, bitLen >>> 0, false);

  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const w = new Uint32Array(64);
  for (let off = 0; off < padLen; off += 64) {
    for (let i = 0; i < 16; i++) {
      w[i] = dv.getUint32(off + i * 4, false);
    }
    for (let i = 16; i < 64; i++) {
      const s0 = rotr(w[i - 15], 7) ^ rotr(w[i - 15], 18) ^ (w[i - 15] >>> 3);
      const s1 = rotr(w[i - 2], 17) ^ rotr(w[i - 2], 19) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i++) {
      const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K256[i] + w[i]) >>> 0;
      const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((v) => v.toString(16).padStart(8, '0'))
    .join('');
}

function computeMerkleRootBrowser(leafStrings) {
  const leaves =
    Array.isArray(leafStrings) && leafStrings.length > 0
      ? leafStrings.map((s) => sha256HexBrowser(`leaf:v2|${s}`))
      : [sha256HexBrowser('leaf:v2|empty')];
  let current = leaves;
  while (current.length > 1) {
    const next = [];
    for (let i = 0; i < current.length; i += 2) {
      const left = current[i];
      const right = i + 1 < current.length ? current[i + 1] : current[i];
      next.push(sha256HexBrowser(`node:v2|${left}|${right}`));
    }
    current = next;
  }
  return current[0];
}

function verifyProofBrowser(
  leafString,
  proof,
  expectedRoot,
  { leafIndex = null, totalLeaves = null } = {}
) {
  if (
    typeof leafString !== 'string' ||
    !Array.isArray(proof) ||
    typeof expectedRoot !== 'string' ||
    !/^[a-f0-9]{64}$/.test(expectedRoot)
  ) {
    return false;
  }
  if (Number.isInteger(totalLeaves) && totalLeaves > 0) {
    const expectedDepth = totalLeaves <= 1 ? 0 : Math.ceil(Math.log2(totalLeaves));
    if (proof.length !== expectedDepth) {
      return false;
    }
  }
  let idx = Number.isInteger(leafIndex) && leafIndex >= 0 ? leafIndex : null;
  let hash = sha256HexBrowser(`leaf:v2|${leafString}`);
  for (const step of proof) {
    if (
      !step ||
      typeof step !== 'object' ||
      (step.position !== 'left' && step.position !== 'right') ||
      typeof step.hash !== 'string' ||
      !/^[a-f0-9]{64}$/.test(step.hash)
    ) {
      return false;
    }
    if (idx !== null) {
      const expectedPos = idx % 2 === 1 ? 'left' : 'right';
      if (step.position !== expectedPos) {
        return false;
      }
      idx = Math.floor(idx / 2);
    }
    if (step.position === 'left') {
      hash = sha256HexBrowser(`node:v2|${step.hash}|${hash}`);
    } else {
      hash = sha256HexBrowser(`node:v2|${hash}|${step.hash}`);
    }
  }
  return hash === expectedRoot;
}

export function computeClaimCommitmentBrowser({
  issueKey,
  slot,
  status,
  checkpointAt,
  checkedAt,
  baselineMerkleRoot,
  liveMerkleRoot,
  leaves,
}) {
  const claimTuple = JSON.stringify([
    String(issueKey || '').trim().toUpperCase(),
    String(slot || 'default').trim().toLowerCase(),
    String(status || ''),
    String(checkpointAt || ''),
    String(checkedAt || ''),
    String(baselineMerkleRoot || ''),
    String(liveMerkleRoot || ''),
  ]);
  const claimLeaf = `claim:v3:${claimTuple}`;
  return computeMerkleRootBrowser([...(Array.isArray(leaves) ? leaves : []), claimLeaf]);
}

const RECEIPT_GLOBAL_RE = /<!--\s*context-checkpoint-receipt-v3:\s*(\{[\s\S]*?\})\s*-->/g;

export function verifyReceiptInBrowser(prReceiptMarkdown, { simulateTamper = false } = {}) {
  if (typeof prReceiptMarkdown !== 'string' || !prReceiptMarkdown.trim()) {
    return { ok: false, code: 'NO_RECEIPT', detail: 'Receipt Markdown unavailable.' };
  }
  const matches = [...prReceiptMarkdown.matchAll(RECEIPT_GLOBAL_RE)];
  if (matches.length === 0) {
    return { ok: false, code: 'MISSING_ENVELOPE', detail: 'No ccp-receipt-v3 envelope found.' };
  }
  if (matches.length > 1) {
    return {
      ok: false,
      code: 'MULTIPLE_RECEIPT_ENVELOPES',
      detail: 'Multiple ccp-receipt-v3 envelopes detected (ambiguous receipt rejected).',
    };
  }
  let env;
  try {
    env = JSON.parse(matches[0][1]);
  } catch {
    return { ok: false, code: 'MALFORMED_JSON', detail: 'Malformed receipt JSON.' };
  }
  if (!env || !['ccp-receipt-v3','ccp-sample-v1'].includes(env.schema)) {
    return { ok: false, code: 'UNSUPPORTED_SCHEMA', detail: 'Unsupported receipt schema version.' };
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
      code: 'MISSING_LEAVES',
      detail: 'Receipt is missing valid Merkle leaves or sibling inclusion proofs.',
    };
  }
  if (new Set(env.leaves).size !== env.leaves.length) {
    return {
      ok: false,
      code: 'DUPLICATE_MERKLE_LEAVES',
      detail: 'Duplicate Merkle leaves detected (odd-leaf duplication malleability blocked).',
    };
  }

  const leavesToVerify = [...env.leaves];
  if (simulateTamper) {
    const first = leavesToVerify[0];
    leavesToVerify[0] = first.endsWith('0')
      ? `${first.slice(0, -1)}f`
      : `${first.slice(0, -1)}0`;
  }

  const recomputedRoot = computeMerkleRootBrowser(leavesToVerify);
  if (
    typeof env.liveMerkleRoot !== 'string' ||
    !/^[a-f0-9]{64}$/.test(env.liveMerkleRoot) ||
    recomputedRoot !== env.liveMerkleRoot
  ) {
    return {
      ok: false,
      code: 'TAMPERED_MERKLE_TREE',
      declaredRoot: env.liveMerkleRoot,
      recomputedRoot,
      leafCount: leavesToVerify.length,
      detail: `Tamper detected: recomputed root ${recomputedRoot.slice(0, 12)}… ≠ declared ${String(
        env.liveMerkleRoot || ''
      ).slice(0, 12)}… (CI gate exit 1).`,
    };
  }

  for (let i = 0; i < leavesToVerify.length; i++) {
    if (
      !verifyProofBrowser(leavesToVerify[i], env.proofs[i], env.liveMerkleRoot, {
        leafIndex: i,
        totalLeaves: leavesToVerify.length,
      })
    ) {
      return {
        ok: false,
        code: 'INVALID_INCLUSION_PROOF',
        declaredRoot: env.liveMerkleRoot,
        recomputedRoot,
        leafCount: leavesToVerify.length,
        detail: `Inclusion proof failed at leaf #${i} (CI gate exit 1).`,
      };
    }
  }

  const expectedReceiptId = `CCP-V3-${recomputedRoot.slice(0, 12).toUpperCase()}`;
  if (env.receiptId !== expectedReceiptId) {
    return {
      ok: false,
      code: 'TAMPERED_RECEIPT_ID',
      declaredRoot: env.liveMerkleRoot,
      recomputedRoot,
      leafCount: leavesToVerify.length,
      detail: `Receipt ID "${env.receiptId}" does not match Merkle root prefix "${expectedReceiptId}".`,
    };
  }

  const expectedClaim = computeClaimCommitmentBrowser({
    issueKey: env.issueKey,
    slot: env.slot,
    status: env.status,
    checkpointAt: env.checkpointAt || null,
    checkedAt: env.checkedAt || null,
    baselineMerkleRoot: env.baselineMerkleRoot || null,
    liveMerkleRoot: env.liveMerkleRoot || null,
    leaves: leavesToVerify,
  });
  if (!env.claimCommitment || env.claimCommitment !== expectedClaim) {
    return {
      ok: false,
      code: 'TAMPERED_CLAIM_BINDING',
      declaredRoot: env.liveMerkleRoot,
      recomputedRoot,
      leafCount: leavesToVerify.length,
      detail: 'Claim commitment mismatch: issueKey, slot, or timestamps were modified (CI gate exit 1).',
    };
  }

  const age = Date.now() - Date.parse(env.checkedAt);
  if (!Number.isFinite(age) || age < -300000 || age > 14400000) {
    return {ok:false,code:'INVALID_AGE', detail:'Check the receipt time. Recheck live data.'};
  }
  const gateFresh = env.status === 'UNCHANGED' && env.baselineMerkleRoot === env.liveMerkleRoot;
  return {
    ok: true,
    gateFresh,
    code: gateFresh ? 'VERIFIED_FRESH' : 'AUTHENTIC_DRIFT_RECEIPT',
    declaredRoot: env.liveMerkleRoot,
    recomputedRoot,
    leafCount: leavesToVerify.length,
    receiptId: env.receiptId,
    detail: gateFresh
      ? `Cryptographic proof valid · ${leavesToVerify.length}/${leavesToVerify.length} SHA-256 leaf proofs verified · CI gate PASS (exit 0).`
      : `Merkle envelope authentic (${leavesToVerify.length} leaves intact), but baseline ≠ live root (${env.status}) · CI gate BLOCKS merge (exit 1).`,
  };
}
