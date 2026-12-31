// Reference for language/cooperative-deadlock-detection-v1.md.
// Each logical execution has at most one mandatory producer. No OR waits.
// A replacement models handoff after removing the old edge atomically.
import test from 'node:test';
import assert from 'node:assert/strict';

function admit(edges, source, target, budget) {
  let remaining = budget;
  for (let at = target; at !== -1; at = edges[at]) {
    if (remaining-- === 0) return 'exhausted';
    if (at === source) return 'cycle';
  }
  return 'accept';
}

// Independent oracle: iteratively remove all executions able to finish.
function cyclic(edges) {
  const pending = new Set(edges.keys());
  let before;
  do {
    before = pending.size;
    for (const id of pending) {
      if (!pending.has(edges[id])) pending.delete(id);
    }
  } while (pending.size !== before);
  return pending.size !== 0;
}

test('all acyclic mandatory wait graphs through five executions, including handoff', () => {
  let graphs = 0, attempts = 0;
  for (let n = 1; n <= 5; n++) {
    for (let code = 0; code < (n + 1) ** n; code++) {
      const edges = Array.from({length:n}, (_, i) =>
        Math.floor(code / (n + 1) ** i) % (n + 1) - 1);
      if (cyclic(edges)) continue;
      graphs++;
      for (let source = 0; source < n; source++) {
        for (let target = 0; target < n; target++) {
          const next = edges.slice();
          next[source] = target;
          assert.equal(admit(edges, source, target, n), cyclic(next) ? 'cycle' : 'accept');
          attempts++;
        }
      }
    }
  }
  assert.equal(graphs, 1441);
  assert.equal(attempts, 34557);
});

test('traversal exhaustion never reports a proven cycle or publishes a wait', () => {
  const edges = Object.freeze([1, 2, -1, -1]);
  assert.equal(admit(edges, 2, 0, 2), 'exhausted');
  assert.equal(admit(edges, 2, 0, 3), 'cycle');
  assert.equal(admit(edges, 3, 0, 2), 'exhausted');
  assert.equal(admit(edges, 3, 0, 3), 'accept');
});
