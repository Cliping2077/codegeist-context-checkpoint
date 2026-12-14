import test from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_24_SCENARIOS } from '../fixtures/synthetic_24_scenarios.mjs';
import { runSyntheticBenchmark } from '../scripts/run-benchmark.mjs';

test('Synthetic 24-scenario benchmark (8 UNCHANGED, 8 REVIEW_REQUIRED, 8 CANNOT_VERIFY) matches frozen ground truth with zero unsafe green fallbacks', async () => {
  assert.equal(SYNTHETIC_24_SCENARIOS.length, 24);
  assert.equal(SYNTHETIC_24_SCENARIOS.filter((s) => s.expectedStatus === 'UNCHANGED').length, 8);
  assert.equal(SYNTHETIC_24_SCENARIOS.filter((s) => s.expectedStatus === 'REVIEW_REQUIRED').length, 8);
  assert.equal(SYNTHETIC_24_SCENARIOS.filter((s) => s.expectedStatus === 'CANNOT_VERIFY').length, 8);

  const result = await runSyntheticBenchmark();
  assert.equal(result.syntheticOnly, true);
  assert.equal(result.exact3WayMatches, 24);
  assert.equal(result.safeUnknownCount, 8);
  assert.equal(result.unsafeGreenOnUnknown, 0);
  assert.deepEqual(result.failures, []);

  // Context Checkpoint achieves 1.0 precision & 1.0 recall on the scoped synthetic contract,
  // whereas anchor.updated heuristic suffers both false positives (S02-S04) and false negatives (S12-S14, S17-S18, S22-S24).
  assert.equal(result.metrics.contextCheckpoint.precision, 1);
  assert.equal(result.metrics.contextCheckpoint.recall, 1);
  assert.ok(result.metrics.anchorUpdatedBaseline.fp >= 3);
  assert.ok(result.metrics.anchorUpdatedBaseline.fn >= 5);
});
