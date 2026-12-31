import test from 'node:test';

// Import the independently executable models: each throws on a violated invariant.
// These are bounded reference checks, not guest/runtime qualification.
test('placement admission and snapshot model', async () => {
  await import('../formal/check-task-actor-with-placement-v1.mjs');
});

test('placement lifecycle and retirement model', async () => {
  await import('../formal/check-task-actor-placement-lifecycle-v1.mjs');
});

test('placement snapshot publication coherence model', async () => {
  await import('../formal/check-placement-snapshot-publication-v1.mjs');
});

test('placement policy ceiling monotonicity and denial controls', async () => {
  await import('../formal/check-placement-policy-ceilings-v1.mjs');
});

test('placement plan freshness and live ceiling revalidation', async () => {
  await import('../formal/check-placement-plan-freshness-v1.mjs');
});

test('exact-empty placement normalization', async () => {
  await import('../formal/check-empty-placement-normalization-v1.mjs');
});

test('ordered placement evaluation and failure-atomic publication', async () => {
  await import('../formal/check-placement-option-publication-v1.mjs');
});

test('nominal placement typing and target separation', async () => {
  await import('../formal/check-placement-nominal-typing-v1.mjs');
});
