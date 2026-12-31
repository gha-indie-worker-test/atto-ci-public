// HOST-ONLY registry integrity and reference oracle.
// This test does not parse .atto source, check admissibility, compile, lower,
// emit a kernel, dispatch a device or execute any AttoLang guest.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';

const root = new URL('../', import.meta.url);
const registry = JSON.parse(readFileSync(new URL('contracts/bend-implicit-parallel-v1.json', root), 'utf8'));
const manifest = JSON.parse(readFileSync(new URL('fixtures/bend-implicit-parallel-v1/manifest.json', root), 'utf8'));
const fixtureRoot = new URL('fixtures/bend-implicit-parallel-v1/', root);

const backends = ['rust-wasm', 'java-graalvm', 'llvm', 'net-nativeaot', 'forge', 'cranelift', 'js'];
const MAX_I64 = (1n << 63n) - 1n;
const MIN_I64 = -(1n << 63n);

const shaBlob = source => createHash('sha1')
  .update('blob ' + Buffer.byteLength(source, 'utf8') + '\0')
  .update(source)
  .digest('hex');

function parallelSum(values, workers) {
  const chunk = Math.max(1, Math.ceil(values.length / workers));
  let total = 0n;
  for (let start = 0; start < values.length; start += chunk) {
    let part = 0n;
    for (const value of values.slice(start, start + chunk)) part += BigInt(value);
    total += part;
  }
  return total;
}

function checkedAdd(a, b) {
  const sum = a + b;
  if (sum > MAX_I64 || sum < MIN_I64) {
    const error = new RangeError('integer_overflow');
    error.code = 'integer_overflow';
    throw error;
  }
  return sum;
}

function checkedSum(values) {
  return values.reduce((acc, value) => checkedAdd(acc, BigInt(value)), 0n);
}

function orderedFloatSum(values) {
  return values.reduce((acc, value) => acc + value, 0);
}

function firstFailedBranch(branches) {
  let index = -1;
  for (const branch of branches) {
    if (branch.ok === false && (index === -1 || branch.index < index)) index = branch.index;
  }
  return index;
}

function simulateDag(tasks, workers) {
  const done = new Set();
  let steps = 0;
  while (done.size < tasks.length && steps < 1000) {
    const ready = tasks.filter(task => !done.has(task.id) && task.deps.every(dep => done.has(dep)));
    if (ready.length === 0) return {completed: done.size, deadlock: true, steps};
    for (const task of ready.slice(0, workers)) done.add(task.id);
    steps++;
  }
  return {completed: done.size, deadlock: done.size < tasks.length, steps};
}

function drainBoundedQueue(total, capacity, budget) {
  let admitted = 0;
  let completed = 0;
  const queue = [];
  for (let step = 0; step < budget; step++) {
    while (queue.length < capacity && admitted < total) queue.push(admitted++);
    if (queue.length > 0) {
      queue.shift();
      completed++;
    }
    if (completed === total) break;
  }
  return {admitted, completed};
}

const notExecuted = () => Object.fromEntries(backends.map(backend => [backend, 'NOT_EXECUTED']));

test('registry identity, spec pointer and unexecuted evidence fail closed', () => {
  assert.equal(registry.schema, 'atto.bend-implicit-parallel.v1/1');
  assert.equal(registry.status, 'TARGET_SOURCE_ONLY');
  assert.equal(registry.spec, 'atto-lang/atto-spec/research/bend-inspired-implicit-parallel-v1.md');
  assert.equal(registry.specPr, 'https://github.com/atto-lang/atto-spec/pull/676');
  assert.equal(registry.companionManifest, 'fixtures/bend-implicit-parallel-v1/manifest.json');
  assert.equal(registry.evidence.kind, 'HOST_ONLY');
  assert.equal(registry.evidence.guest_execution, 'NOT_EXECUTED');
  assert.equal(registry.evidence.gpu_execution, 'NOT_EXECUTED');
  assert.equal(registry.evidence.host_ci, 'NOT_EXECUTED_CURRENT_HEAD');
  assert.match(registry.evidence.note, /does not parse \.atto source/);
  assert.deepEqual(registry.backends, backends);
  assert.deepEqual(Object.keys(registry.backendRoles), backends);
  for (const role of Object.values(registry.backendRoles)) assert.ok(role.length > 20);
  assert.equal(registry.numericPolicies['checked-integer'].overflow, 'typed failure, never wrapping');
  assert.equal(registry.numericPolicies['binary-float'].implicitReassociation, 'rejected');
  for (const value of Object.values(registry.admission)) assert.equal(value, true);
  assert.match(registry.aotContract.runtimeCodegen, /forbidden/);
  assert.match(registry.aotContract.workerPool, /fixed startup ceiling/);
  assert.match(registry.aotContract.recursion, /checked finite measure/);
  assert.match(registry.safetyModel.deadlock.waitGraph, /acyclic by construction/);
  assert.match(registry.safetyModel.deadlock.joinPolicy, /non-blocking/);
  assert.match(registry.safetyModel.race.partitionRule, /disjoint write set/);
  assert.match(registry.safetyModel.race.atomics, /not admitted/);
  assert.match(registry.safetyModel.starvation.queues, /bounded/);
  assert.match(registry.safetyModel.starvation.reservedCapacity, /real-time/);
});

test('cases are unique, balanced and every backend remains NOT_EXECUTED', () => {
  const ids = new Set();
  const names = new Set();
  let positive = 0;
  let negative = 0;
  assert.ok(registry.cases.length >= 20);
  for (const entry of registry.cases) {
    assert.match(entry.id, /^IPV1-[0-9]{3}$/);
    assert.ok(!ids.has(entry.id), entry.id);
    ids.add(entry.id);
    assert.ok(!names.has(entry.name), entry.name);
    names.add(entry.name);
    assert.deepEqual(entry.execution, notExecuted(), entry.id);
    if (entry.classification === 'positive') {
      positive++;
      assert.ok(['value', 'error', 'admitted'].includes(entry.expected.kind), entry.id);
    } else {
      negative++;
      assert.equal(entry.classification, 'negative');
      assert.equal(entry.expected.kind, 'error');
      assert.match(entry.expected.code, /^E_[A-Z_]+$/);
      assert.equal(entry.expected.guest_artifact, false);
    }
  }
  assert.ok(positive >= 10);
  assert.ok(negative >= 10);
});

test('independent reference oracle matches the pinned semantic expectations', () => {
  const tree = registry.cases.find(entry => entry.name === 'tree-sum-fork-join');
  const treeValues = [3, 7, 11, 21];
  for (const [workers, expected] of Object.entries(tree.expected.workers)) {
    assert.equal(parallelSum(treeValues, Number(workers)), BigInt(expected), workers);
  }

  const squares = registry.cases.find(entry => entry.name === 'par-map-squares');
  assert.deepEqual([1, 2, 3, 4, 5, 6].map(value => value * value), squares.expected.value);

  const total = registry.cases.find(entry => entry.name === 'par-reduce-checked-sum');
  assert.equal(Number(checkedSum([10, 20, 12])), total.expected.value);

  const overflow = registry.cases.find(entry => entry.name === 'par-reduce-overflow-typed');
  assert.throws(() => checkedSum([9223372036854775807, 1]), error => error.code === overflow.expected.code);

  const ordered = registry.cases.find(entry => entry.name === 'ordered-float-fold-bitwise');
  assert.equal(String(orderedFloatSum([0.1, 0.2, 0.3])), ordered.expected.value);
  assert.equal(ordered.expected.bitwiseRequired, true);

  const unordered = registry.cases.find(entry => entry.name === 'unordered-float-fold-tolerance');
  const approximate = orderedFloatSum([0.1, 0.2, 0.3]);
  assert.ok(Math.abs(approximate - unordered.expected.approx) <= unordered.expected.tolerance);
  assert.equal(unordered.expected.bitwiseRequired, false);

  const gpu = registry.cases.find(entry => entry.name === 'gpu-scalar-map-eligible');
  assert.equal([2, 4, 6].reduce((acc, value) => acc + value, 0), gpu.expected.value);

  const failure = registry.cases.find(entry => entry.name === 'failure-index-deterministic');
  for (const order of failure.expected.completionOrders) {
    const branches = order.map(index => ({index, ok: index !== failure.expected.branchIndex}));
    assert.equal(firstFailedBranch(branches), failure.expected.branchIndex, String(order));
  }

  const depth = registry.cases.find(entry => entry.name === 'depth-budget-admitted');
  assert.ok(depth.expected.depth <= depth.expected.maxDepth);
  assert.ok(!(depth.expected.maxDepth + 1 <= depth.expected.maxDepth));

  const invariant = registry.cases.find(entry => entry.name === 'associative-partition-invariance');
  for (const partition of invariant.expected.partitions) {
    assert.equal(parallelSum(treeValues, partition), BigInt(invariant.expected.value), String(partition));
  }

  const override = registry.cases.find(entry => entry.name === 'sequential-override-identical');
  assert.equal(Number(checkedSum([10, 20, 12])), override.expected.value);
  assert.equal(override.expected.override, 'sequential');

  const progress = registry.cases.find(entry => entry.name === 'fork-join-dag-progress');
  const tasks = [
    {id: 0, deps: []},
    {id: 1, deps: [0]},
    {id: 2, deps: [0]},
    {id: 3, deps: [1]},
    {id: 4, deps: [1]},
    {id: 5, deps: [2]},
    {id: 6, deps: [3, 4]},
    {id: 7, deps: [5, 6]}
  ];
  for (const [workers, expected] of Object.entries(progress.expected.workers)) {
    const result = simulateDag(tasks, Number(workers));
    assert.equal(result.completed, expected, workers);
    assert.equal(result.deadlock, progress.expected.deadlock, workers);
    assert.equal(result.completed, tasks.length, workers);
  }

  const drain = registry.cases.find(entry => entry.name === 'bounded-queue-drain');
  const drained = drainBoundedQueue(drain.expected.units, drain.expected.queueCapacity, 1000);
  assert.equal(drained.admitted, drain.expected.admitted);
  assert.equal(drained.completed, drain.expected.completed);
  assert.equal(drain.expected.starvation, false);

  const aot = registry.cases.find(entry => entry.name === 'aot-plan-fully-lowered');
  assert.equal(aot.expected.runtimeCodegen, false);
  assert.equal(aot.expected.manifestComplete, true);
  assert.ok(aot.expected.precompiledKernels > 0);
  assert.ok(aot.expected.precompiledKernels <= aot.expected.regions);
  assert.equal(registry.aotContract.runtimeCodegen.includes('JIT'), true);
});

test('source fixtures pin exact Git blobs, markers and honest status', () => {
  assert.equal(manifest.schemaVersion, 1);
  assert.equal(manifest.id, 'atto-bend-implicit-parallel-v1');
  assert.equal(manifest.status, 'CANDIDATE_SOURCE_NOT_EXECUTED');
  assert.equal(manifest.spec, registry.spec);
  assert.equal(manifest.specPr, registry.specPr);
  assert.deepEqual(Object.keys(manifest.backendResults), backends);
  for (const state of Object.values(manifest.backendResults)) assert.equal(state, 'not_executed');
  assert.equal(manifest.fixtures.length, 24);

  const ids = new Set();
  const paths = new Set();
  for (const fixture of manifest.fixtures) {
    assert.ok(!ids.has(fixture.id), fixture.id);
    ids.add(fixture.id);
    assert.ok(!paths.has(fixture.path), fixture.path);
    paths.add(fixture.path);
    assert.match(fixture.path, /^[a-z0-9-]+\.atto$/);
    assert.ok(['accept', 'semantic-failure', 'reject'].includes(fixture.kind), fixture.id);
    assert.equal(fixture.status, 'not_executed');
    assert.match(fixture.blob, /^[0-9a-f]{40}$/);
    assert.ok(Array.isArray(fixture.markers) && fixture.markers.length > 0);

    const source = readFileSync(new URL(fixture.path, fixtureRoot), 'utf8');
    assert.equal(shaBlob(source), fixture.blob, fixture.id);
    assert.match(source, /PROPOSED AttoLang source/, fixture.id);
    assert.match(source, /NOT PARSEABLE/, fixture.id);
    assert.match(source, /NOT EXECUTED/, fixture.id);
    for (const marker of fixture.markers) assert.ok(source.includes(marker), fixture.id + ' missing ' + marker);

    if (fixture.kind === 'reject') {
      assert.match(fixture.diagnostic, /^E_[A-Z_]+$/);
      const semanticCase = registry.cases.find(entry => entry.fixtureId === fixture.id);
      assert.ok(semanticCase, fixture.id + ' has no registry case');
      assert.equal(semanticCase.expected.code, fixture.diagnostic, fixture.id);
    }
  }

  for (const entry of registry.cases) {
    if (entry.fixtureId) assert.ok(ids.has(entry.fixtureId), entry.id + ' references ' + entry.fixtureId);
  }
});

test('source-only registry cannot be mistaken for compiler or device evidence', () => {
  assert.match(manifest.provenance, /does not certify/);
  assert.equal(registry.status, 'TARGET_SOURCE_ONLY');
  assert.equal(registry.evidence.guest_execution, 'NOT_EXECUTED');
  assert.equal(registry.evidence.gpu_execution, 'NOT_EXECUTED');
  for (const entry of registry.cases) {
    assert.ok(!Object.values(entry.execution).includes('PASS'), entry.id);
  }
});
