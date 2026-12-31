import test from 'node:test';
import assert from 'node:assert/strict';
import {
  PLAN_SCHEMA, MANIFEST_SCHEMA, EVIDENCE, I64_MAX,
  admit, buildManifest, execute, explore, drain, reductionTree,
  mutate, mutationExpectations,
} from '../scripts/implicit-parallel-aot-safety-v1.mjs';

// Every fixture below is a host-only analogue of a target in
// atto-platform-conformance contracts/bend-implicit-parallel-v1.json. It is not
// a compiled .atto program and proves no backend, scheduler or device behaviour.

const base = (over = {}) => ({
  schema: PLAN_SCHEMA,
  id: 'tree-sum-par',
  depth: 2, maxDepth: 4,
  fanOut: 2, maxFanOut: 4,
  workers: 4, poolCeiling: 8, queueCapacity: 8,
  join: 'helping',
  effects: [],
  captures: [{name: 'tree', mutable: false}],
  branches: [
    {index: 0, reads: ['tree.left'], writes: ['out/0'], waits: []},
    {index: 1, reads: ['tree.right'], writes: ['out/1'], waits: []},
  ],
  writeProof: 'disjoint',
  operator: {op: 'add', associative: true, identity: 0},
  numeric: {element: 'checked-integer', mode: 'checked'},
  placement: {target: 'cpu'},
  device: {crossTenant: false, escape: false, unboundedAlloc: false, closure: false, waitUnderLock: false, staleGeneration: false},
  aot: {runtimeCodegen: false, partialPublishBeforeJoin: false, regions: 1, precompiledKernels: 1, manifestComplete: true},
  workload: {kind: 'int-reduce', values: [40, 2]},
  ...over,
});

const floatPlan = (over = {}) => base({
  id: 'float-fold-par',
  branches: [{index: 0, reads: ['xs'], writes: [], waits: []}],
  fanOut: 1,
  operator: {op: 'add', associative: false, identity: 0},
  workload: {kind: 'float-reduce', values: [0.1, 0.2, 0.3]},
  ...over,
});

// --- admission ------------------------------------------------------------

test('IPV1-001: admitted tree-sum emits a complete static manifest', () => {
  const result = admit(base());
  assert.equal(result.ok, true);
  const m = result.manifest;
  assert.equal(m.schema, MANIFEST_SCHEMA);
  assert.equal(m.region, 'tree-sum-par');
  assert.equal(m.runtimeCodegen, false);
  assert.equal(m.evidence, EVIDENCE);
  assert.deepEqual(m.bounds, {depth: 2, maxDepth: 4, fanOut: 2, maxFanOut: 4, queueCapacity: 8, workers: 4, poolCeiling: 8});
  assert.equal(m.kernels.length, 1);
  assert.equal(m.kernels[0].precompiled, true);
  assert.match(m.digest, /^[0-9a-f]{64}$/);
  assert.equal(JSON.stringify(buildManifest(result.plan)), JSON.stringify(m));
});

test('IPV1-007: required GPU placement is admitted only with an admitted provider and precompiled kernels', () => {
  const ok = admit(base({placement: {target: 'gpu', provider: 'admitted'}}));
  assert.equal(ok.ok, true);
  assert.equal(ok.manifest.placement, 'gpu');
  assert.equal(ok.manifest.kernels[0].provider, 'admitted');
  assert.equal(ok.manifest.runtimeCodegen, false);
});

test('IPV1-005: ordered float mode is admitted without an associativity proof', () => {
  const result = admit(floatPlan({numeric: {element: 'binary-float', mode: 'ordered'}}));
  assert.equal(result.ok, true);
  assert.equal(result.manifest.numeric.mode, 'ordered');
});

test('IPV1-006: unordered float mode requires and records a finite tolerance', () => {
  const result = admit(floatPlan({numeric: {element: 'binary-float', mode: 'unordered', tolerance: 1e-12}}));
  assert.equal(result.ok, true);
  assert.equal(result.manifest.numeric.tolerance, 1e-12);
});

test('manifest digest is stable for the same plan and changes with a bound', () => {
  const a = admit(base()).manifest.digest;
  const b = admit(base()).manifest.digest;
  const c = admit(base({maxDepth: 5})).manifest.digest;
  assert.equal(a, b);
  assert.notEqual(a, c);
});

// --- negative admission ---------------------------------------------------

test('every registry mutation is rejected with its pinned diagnostic and no manifest', () => {
  const expectations = mutationExpectations();
  assert.ok(Object.keys(expectations).length >= 23);
  for (const [name, code] of Object.entries(expectations)) {
    const result = admit(mutate(base(), name));
    assert.equal(result.ok, false, `${name} must be rejected`);
    assert.equal(result.code, code, `${name} diagnostic`);
    assert.equal(result.manifest, undefined, `${name} must emit no artifact`);
  }
});

test('mutation controls are distinct plans, not in-place edits', () => {
  const original = base();
  const snapshot = JSON.stringify(original);
  mutate(original, 'parking-join');
  mutate(original, 'overlapping-writes');
  assert.equal(JSON.stringify(original), snapshot);
});

test('a non-canonical or foreign-schema plan is rejected before any rule runs', () => {
  assert.equal(admit(null).code, 'MODEL_PLAN_INVALID');
  assert.equal(admit({...base(), schema: 'other'}).code, 'MODEL_PLAN_INVALID');
  assert.equal(admit({...base(), id: 'Not A Slug'}).code, 'MODEL_PLAN_INVALID');
});

// --- deterministic execution ---------------------------------------------

test('IPV1-003/IPV1-010/IPV1-012: checked integer reduction is identical at 1/2/8/64 workers', () => {
  const plan = base({poolCeiling: 64, workload: {kind: 'int-reduce', values: [10, 20, 5, 7]}});
  const results = [1, 2, 8, 64].map(workers => execute(plan, {workers}));
  for (const r of results) {
    assert.equal(r.kind, 'value');
    assert.equal(r.value, 42);
    assert.equal(r.evidence, EVIDENCE);
  }
  assert.equal(new Set(results.map(r => r.exact)).size, 1);
});

test('IPV1-004: checked overflow is a typed failure at the same tree node for every worker count', () => {
  const plan = base({poolCeiling: 64, workload: {kind: 'int-reduce', values: [I64_MAX.toString(), '1']}});
  const failures = [1, 2, 8, 64].map(workers => execute(plan, {workers}));
  for (const f of failures) {
    assert.equal(f.kind, 'error');
    assert.equal(f.code, 'integer_overflow');
    assert.equal(f.node, 'n2');
  }
});

test('IPV1-002: map keeps source order independent of worker count', () => {
  const plan = base({workload: {kind: 'int-map', values: [1, 2, 3, 4, 5, 6]}});
  for (const workers of [1, 2, 8]) {
    assert.deepEqual(execute(plan, {workers}).value, [1, 4, 9, 16, 25, 36]);
  }
});

test('IPV1-005: ordered float fold matches the documented sequential grouping bitwise', () => {
  const plan = floatPlan({numeric: {element: 'binary-float', mode: 'ordered'}});
  const results = [1, 2, 8].map(workers => execute(plan, {workers}));
  for (const r of results) {
    assert.equal(r.value, 0.6000000000000001);
    assert.equal(r.bitwiseRequired, true);
    assert.equal(r.shape, 'left');
  }
  assert.equal(new Set(results.map(r => r.value)).size, 1);
});

test('IPV1-006: unordered float fold stays inside the declared tolerance and is not ordered parity', () => {
  const plan = floatPlan({numeric: {element: 'binary-float', mode: 'unordered', tolerance: 1e-12}});
  const result = execute(plan, {workers: 4});
  assert.equal(result.approx, true);
  assert.equal(result.orderedParity, false);
  assert.ok(Math.abs(result.value - 0.6000000000000001) <= 1e-12);
});

test('IPV1-008: failure identity is the lowest failing branch, not completion order', () => {
  const plan = base({workload: {kind: 'branch-failure', branches: [{index: 0, fails: true}, {index: 1, fails: true}]}});
  const first = execute(plan, {workers: 4, completionOrder: [0, 1]});
  const second = execute(plan, {workers: 4, completionOrder: [1, 0]});
  assert.equal(first.branchIndex, 0);
  assert.equal(second.branchIndex, 0);
  assert.deepEqual(first.completionOrder, [0, 1]);
  assert.deepEqual(second.completionOrder, [1, 0]);
});

test('IPV1-011: sequential override produces the same value as the parallel plan', () => {
  const plan = base({workload: {kind: 'int-reduce', values: [10, 20, 5, 7]}});
  const parallel = execute(plan, {workers: 8});
  const sequential = execute({...plan, sequentialOverride: true}, {workers: 1});
  assert.equal(parallel.value, sequential.value);
  assert.equal(parallel.exact, sequential.exact);
  assert.equal(sequential.shape, 'left');
});

test('reduction tree shapes are fixed at admission, not chosen by the runtime', () => {
  const balanced = reductionTree(5, 'balanced');
  const left = reductionTree(5, 'left');
  assert.equal(balanced.nodes.length, 9);
  assert.equal(left.nodes.length, 9);
  assert.notDeepEqual(balanced.nodes.map(n => n.children), left.nodes.map(n => n.children));
});

// --- progress, deadlock and starvation -----------------------------------

test('IPV1-012: helping fork/join completes with no deadlock and no parked worker', () => {
  const plan = base({workload: {kind: 'int-reduce', values: [5, 3]}});
  for (const workers of [1, 2, 4]) {
    const r = explore(plan, {workers});
    assert.equal(r.status, 'completed', `workers=${workers}`);
    assert.equal(r.deadlock, false);
    assert.equal(r.parkedWorkers, 0);
    assert.equal(r.scheduler, 'helping');
    assert.equal(r.evidence, EVIDENCE);
  }
  assert.equal(execute(plan, {workers: 4}).value, 8);
});

test('a parking-join scheduler mutant deadlocks a single carrier', () => {
  const plan = base({workload: {kind: 'int-reduce', values: [1, 1, 1]}});
  const r = explore(plan, {workers: 1, join: 'parking'});
  assert.equal(r.status, 'deadlock');
  assert.equal(r.deadlock, true);
  assert.equal(r.parkedWorkers, 1);
  assert.ok(r.trace.length > 0);
  assert.ok(r.trace.some(step => step.startsWith('complete:')));
});

test('admission rejects parking join before it can reach a runtime', () => {
  const result = admit(mutate(base(), 'parking-join'));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'E_PAR_BLOCKING_JOIN');
});

test('IPV1-013: bounded queue drains every unit with backpressure and no starvation', () => {
  const r = drain(100, {capacity: 4, workers: 8});
  assert.equal(r.admitted, 100);
  assert.equal(r.completed, 100);
  assert.equal(r.dropped, 0);
  assert.equal(r.starvation, false);
  assert.ok(r.maxQueueDepth <= 4);
  assert.ok(r.maxWait <= 100);
  assert.equal(r.evidence, EVIDENCE);
});

test('exploration is deterministic for identical plans and worker counts', () => {
  const plan = base({workload: {kind: 'int-reduce', values: [1, 1, 1]}});
  assert.deepEqual(explore(plan, {workers: 2}), explore(plan, {workers: 2}));
});

test('a wait cycle is rejected before progress exploration', () => {
  const result = admit(mutate(base(), 'wait-cycle'));
  assert.equal(result.ok, false);
  assert.equal(result.code, 'E_PAR_WAIT_CYCLE');
});

// --- AOT audit ------------------------------------------------------------

test('IPV1-014: manifest covers every region and no runtime code generation is reachable', () => {
  const result = admit(base({aot: {runtimeCodegen: false, partialPublishBeforeJoin: false, regions: 3, precompiledKernels: 3, manifestComplete: true}}));
  assert.equal(result.ok, true);
  assert.equal(result.manifest.kernels.length, 3);
  assert.equal(result.manifest.runtimeCodegen, false);
  assert.ok(result.manifest.kernels.every(k => k.precompiled === true));
});

test('a runtime-codegen or incomplete manifest plan emits no artifact', () => {
  for (const name of ['runtime-codegen', 'manifest-incomplete']) {
    const result = admit(mutate(base(), name));
    assert.equal(result.ok, false);
    assert.equal(result.manifest, undefined);
  }
});

test('GPU manifest requires one precompiled kernel per region', () => {
  const bad = base({placement: {target: 'gpu', provider: 'admitted'}, aot: {runtimeCodegen: false, partialPublishBeforeJoin: false, regions: 2, precompiledKernels: 1, manifestComplete: true}});
  assert.equal(admit(bad).code, 'MODEL_AOT_PLAN_INCOMPLETE');
});

test('no model result claims guest, compiler or device execution', () => {
  const outputs = [
    admit(base()).manifest,
    execute(base(), {workers: 2}),
    explore(base({workload: {kind: 'int-reduce', values: [1, 1]}}), {workers: 2}),
    drain(8, {capacity: 2, workers: 2}),
  ];
  for (const out of outputs) assert.equal(out.evidence, EVIDENCE);
});
