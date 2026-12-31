import test from 'node:test';
import assert from 'node:assert/strict';
import { GpuActorPopulationReference } from '../src/gpu-actor-population-reference-v0.mjs';

// Host reference only. No backend guest, GPU launch, device or performance evidence.
test('integer actor updates across 1024 independent state slots and uneven batches', () => {
  const n = 1024;
  const pop = new GpuActorPopulationReference({ actorCount: n, mailboxCapacity: 4 });
  const expected = Array(n).fill(0);
  for (let round = 0; round < 4; round++) {
    for (let id = 0; id < n; id++) {
      const delta = ((id ^ (round * 31)) & 7) - 3;
      pop.send(id, delta);
      expected[id] += delta;
    }
  }
  let count = 0;
  for (;;) {
    const jobs = pop.dispatch(37);
    if (!jobs.length) break;
    assert.equal(new Set(jobs.map(j => j.actorId)).size, jobs.length);
    for (const job of jobs.reverse()) {
      assert.equal(pop.complete(job).committed, true);
      count++;
    }
  }
  assert.equal(count, n * 4);
  assert.deepEqual(pop.snapshot().actors.map(a => a.value), expected);
});

test('bounded dispatch rotates across continuously eligible actors', () => {
  const pop = new GpuActorPopulationReference({actorCount: 5, mailboxCapacity: 2});
  for (let i = 0; i < 5; i++) pop.send(i, 1);
  const order = [];
  for (let i = 0; i < 10; i++) {
    const [job] = pop.dispatch(1);
    order.push(job.actorId);
    pop.complete(job);
    pop.send(job.actorId, 1);
  }
  assert.deepEqual(order, [0,1,2,3,4,0,1,2,3,4]);
});

test('cancelled state transition waits for fence and cannot overwrite restarted slot', () => {
  const pop = new GpuActorPopulationReference({actorCount: 2});
  pop.send(0, 17);
  const [job] = pop.dispatch(1);
  pop.requestClose(0);
  assert.throws(() => pop.complete(job, {fenceObserved: false}), /DEVICE_NOT_QUIESCENT/);
  assert.throws(() => pop.restart(0), /DEVICE_NOT_QUIESCENT/);
  assert.equal(pop.complete(job).committed, false);
  pop.restart(0, 19);
  assert.throws(() => pop.complete(job), /STALE_OR_FORGED_TICKET/);
  assert.equal(pop.snapshot().actors[0].value, 19);
  assert.equal(pop.snapshot().actors[1].value, 0);
});

test('checked integer overflow does not corrupt adjacent actor or publish state', () => {
  const pop = new GpuActorPopulationReference({actorCount: 2, initialValue: Number.MAX_SAFE_INTEGER});
  pop.send(0, 1);
  pop.send(1, -1);
  const jobs = pop.dispatch(2);
  const results = jobs.map(job => pop.complete(job));
  assert.equal(results[0].error, 'ARITHMETIC_OVERFLOW');
  assert.equal(results[1].committed, true);
  assert.deepEqual(pop.snapshot().actors.map(a => a.value), [Number.MAX_SAFE_INTEGER, Number.MAX_SAFE_INTEGER - 1]);
});
