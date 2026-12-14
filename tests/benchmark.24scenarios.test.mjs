import test from 'node:test';
import assert from 'node:assert/strict';
import { SYNTHETIC_36_SCENARIOS } from '../fixtures/synthetic_24_scenarios.mjs';
import { runSyntheticBenchmark } from '../scripts/run-benchmark.mjs';

test('Synthetic 36-scenario cross-product benchmark (12 UNCHANGED, 12 REVIEW_REQUIRED, 12 CANNOT_VERIFY) matches frozen ground truth with zero unsafe green fallbacks', async () => {
  assert.equal(SYNTHETIC_36_SCENARIOS.length, 36);
  assert.equal(SYNTHETIC_36_SCENARIOS.filter((s) => s.expectedStatus === 'UNCHANGED').length, 12);
  assert.equal(SYNTHETIC_36_SCENARIOS.filter((s) => s.expectedStatus === 'REVIEW_REQUIRED').length, 12);
  assert.equal(SYNTHETIC_36_SCENARIOS.filter((s) => s.expectedStatus === 'CANNOT_VERIFY').length, 12);

  const result = await runSyntheticBenchmark();
  assert.equal(result.syntheticOnly, true);
  assert.equal(result.exact3WayMatches, 36);
  assert.equal(result.safeUnknownCount, 12);
  assert.equal(result.unsafeGreenOnUnknown, 0);
  assert.deepEqual(result.failures, []);

  assert.equal(result.metrics.contextCheckpoint.precision, 1);
  assert.equal(result.metrics.contextCheckpoint.recall, 1);
  assert.ok(result.metrics.anchorUpdatedBaseline.fp >= 4);
  assert.ok(result.metrics.anchorUpdatedBaseline.fn >= 10);
});
