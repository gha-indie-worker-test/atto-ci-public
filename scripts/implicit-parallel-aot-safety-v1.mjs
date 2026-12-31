// Source-free admission, execution-plan and progress oracle for the
// Bend-inspired implicit-parallel proposal. NOT an AttoLang parser, compiler,
// runtime scheduler, AOT artifact or guest execution proof.
//
// Every input is a set of facts a frontend/compiler is required to derive from
// typed HIR: effects, captures, write sets, wait edges, bounds, operator laws,
// placement evidence and the static plan. The model checks that those facts are
// jointly admissible, emits the manifest the AOT artifact must carry, and then
// explores scheduling choices over the admitted plan. It cannot decide whether
// a real compiler derived the facts correctly; that is the P1/P3/P5 gate.
import {createHash} from 'node:crypto';

export const PLAN_SCHEMA = 'atto.implicit-parallel.plan.v1';
export const MANIFEST_SCHEMA = 'atto.implicit-parallel.manifest.v1';
export const EVIDENCE = 'REFERENCE_MODEL_ONLY_NOT_GUEST_EXECUTION';

export const I64_MIN = -(1n << 63n);
export const I64_MAX = (1n << 63n) - 1n;

const MAX_NODES = 4096;
const MAX_EXPLORE_NODES = 12;
const MAX_STATES = 200_000;

const hash = x => createHash('sha256').update(JSON.stringify(x)).digest('hex');
const fail = (code, detail) => ({ok: false, kind: 'admission', code, detail});
const isInt = x => Number.isInteger(x) && x >= 0;

function demand(condition, message) {
  if (!condition) throw Error(message);
}

// Plans are plain JSON facts. Reject anything that is not canonical so a digest
// never depends on key order, prototypes or non-finite numbers.
function canonical(value) {
  demand(value !== null && typeof value === 'object', 'plan must be an object');
  const encoded = JSON.stringify(value);
  demand(encoded !== undefined && encoded.length <= 1_000_000, 'plan is not serializable or is oversized');
  const copy = JSON.parse(encoded);
  demand(JSON.stringify(copy) === encoded, 'plan is not canonical JSON');
  return copy;
}

function overlap(a = [], b = []) {
  const set = new Set(a);
  return b.filter(x => set.has(x));
}

function waitCycle(branches) {
  const indexes = new Set(branches.map(b => b.index));
  const edges = new Map(branches.map(b => [b.index, (b.waits ?? []).filter(w => indexes.has(w))]));
  const state = new Map();
  let cycle = null;
  const visit = (node, path) => {
    if (cycle) return;
    if (state.get(node) === 1) {
      cycle = path.slice(path.indexOf(node)).concat(node);
      return;
    }
    if (state.get(node) === 2) return;
    state.set(node, 1);
    for (const next of edges.get(node) ?? []) visit(next, path.concat(next));
    state.set(node, 2);
  };
  for (const b of branches) visit(b.index, [b.index]);
  return cycle;
}

// Admission rules run in this fixed order. The first violated fact produces the
// stable diagnostic; later facts are not reported. Registry codes come from
// atto-platform-conformance contracts/bend-implicit-parallel-v1.json. Codes
// prefixed MODEL_ are local to this oracle and are not conformance targets.
const RULES = [
  ['E_AOT_RUNTIME_CODEGEN', p => p.aot?.runtimeCodegen === true,
    'runtime source compiler/JIT/NVRTC/dynamic kernel load is reachable'],
  ['E_PAR_PARTIAL_PUBLISH', p => p.aot?.partialPublishBeforeJoin === true,
    'a branch publishes into the shared result before the region join'],
  ['E_GPU_LOCK_WAIT', p => p.placement?.target === 'gpu' && p.device?.waitUnderLock === true,
    'a host state lock is held across device submission/fence'],
  ['E_GPU_TENANT_MISMATCH', p => p.device?.crossTenant === true,
    'a launch or buffer would cross a tenant/isolation boundary'],
  ['E_GPU_CLOSURE', p => p.device?.closure === true,
    'the device region captures a host closure or callback'],
  ['E_GPU_ALLOC_UNBOUNDED', p => p.device?.unboundedAlloc === true,
    'device allocation has no proved finite bound'],
  ['E_PAR_DEVICE_ESCAPE', p => p.device?.escape === true,
    'a device loan outlives the region or aliases a second writer'],
  ['MODEL_STALE_DEVICE_GENERATION', p => p.device?.staleGeneration === true,
    'a stale-generation device buffer would be admitted'],
  ['E_GPU_UNAVAILABLE', p => p.placement?.target === 'gpu' && p.placement?.provider !== 'admitted',
    'on gpu is a requirement and no admitted device/provider exists; no CPU fallback'],
  ['E_PAR_MUTABLE_CAPTURE', p => (p.captures ?? []).some(c => c.mutable === true),
    'a branch captures mutable state that is not branch-private'],
  ['E_PAR_EFFECT', p => (p.effects ?? []).length > 0,
    'the region contains an effect outside the pure, non-suspending subset'],
  ['E_PAR_WAIT_CYCLE', p => waitCycle(p.branches ?? []) !== null,
    'branch wait edges contain a cycle'],
  ['E_PAR_BLOCKING_WAIT', p => (p.branches ?? []).some(b => (b.waits ?? []).length > 0),
    'a branch waits on a sibling, actor, future, lock or device event'],
  ['E_PAR_BLOCKING_JOIN', p => p.join === 'parking',
    'the region join parks a carrier instead of executing remaining admitted work'],
  ['E_PAR_ALIAS_WRITE', p => {
    const branches = p.branches ?? [];
    if (p.writeProof === 'disjoint') return false;
    for (let i = 0; i < branches.length; i++) {
      for (let j = i + 1; j < branches.length; j++) {
        if (overlap(branches[i].writes, branches[j].writes).length > 0) return true;
      }
    }
    return false;
  }, 'two branches have an unproved-overlapping mutable write set'],
  ['E_PAR_DEPTH_BUDGET', p => !isInt(p.depth) || !isInt(p.maxDepth) || p.depth > p.maxDepth,
    'region depth exceeds the admitted ceiling'],
  ['E_PAR_FANOUT_BUDGET', p => {
    if (!isInt(p.fanOut) || !isInt(p.maxFanOut)) return true;
    if (p.fanOut > p.maxFanOut) return true;
    return (p.branches ?? []).length > p.fanOut;
  }, 'region fan-out exceeds the admitted ceiling'],
  ['MODEL_QUEUE_BOUND', p => !isInt(p.queueCapacity) || p.queueCapacity < 1 || p.queueCapacity > 1_000_000,
    'task queue capacity is not a finite admitted bound'],
  ['E_PAR_FLOAT_REASSOC', p => {
    const numeric = p.numeric ?? {};
    if (numeric.element !== 'binary-float') return false;
    return !['ordered', 'unordered'].includes(numeric.mode);
  }, 'binary-float parallel reduction would reassociate without an explicit ordered/unordered mode'],
  ['MODEL_FLOAT_TOLERANCE', p => p.numeric?.mode === 'unordered' &&
    !(typeof p.numeric.tolerance === 'number' && p.numeric.tolerance >= 0),
    'unordered float mode has no declared finite tolerance'],
  ['E_PAR_NON_ASSOCIATIVE', p => {
    const op = p.operator ?? {};
    if (op.associative === true) return false;
    return !(p.numeric?.mode === 'ordered' || p.numeric?.mode === 'unordered' || p.sequentialOverride === true);
  }, 'the reduction operator is not proved associative and no ordered/unordered override was requested'],
  ['MODEL_OPERATOR_IDENTITY', p => {
    const kind = p.workload?.kind ?? '';
    if (!kind.endsWith('reduce')) return false;
    return p.operator?.identity === null || p.operator?.identity === undefined;
  }, 'a reduction has no explicit identity value'],
  ['MODEL_WORKER_CEILING', p => !isInt(p.workers) || !isInt(p.poolCeiling) || p.workers < 1 || p.workers > p.poolCeiling,
    'requested worker count exceeds the fixed pool ceiling'],
  ['MODEL_AOT_PLAN_INCOMPLETE', p => {
    const aot = p.aot ?? {};
    if (!isInt(aot.regions) || aot.regions < 1) return true;
    if (!isInt(aot.precompiledKernels)) return true;
    if (aot.manifestComplete !== true) return true;
    if (p.placement?.target === 'gpu' && aot.precompiledKernels !== aot.regions) return true;
    return false;
  }, 'the static execution manifest does not cover every region and precompiled kernel'],
];

export function admit(rawPlan) {
  let plan;
  try {
    plan = canonical(rawPlan);
  } catch (error) {
    return fail('MODEL_PLAN_INVALID', error.message);
  }
  if (plan.schema !== PLAN_SCHEMA) {
    return fail('MODEL_PLAN_INVALID', `schema must be ${PLAN_SCHEMA}`);
  }
  if (typeof plan.id !== 'string' || !/^[a-z][a-z0-9-]{0,63}$/.test(plan.id)) {
    return fail('MODEL_PLAN_INVALID', 'id must be a lowercase slug');
  }
  for (const [code, test, detail] of RULES) {
    if (test(plan)) return fail(code, detail);
  }
  if ((plan.branches ?? []).length > MAX_NODES ||
      (plan.workload?.values?.length ?? 0) > MAX_NODES) {
    return fail('MODEL_PLAN_INVALID', 'plan exceeds oracle node bound');
  }
  return {ok: true, plan, manifest: buildManifest(plan)};
}

export function buildManifest(plan) {
  const placement = plan.placement?.target ?? 'cpu';
  const kernels = [];
  for (let i = 0; i < (plan.aot?.precompiledKernels ?? 0); i++) {
    kernels.push({
      id: `${plan.id}/kernel/${i}`,
      provider: placement === 'gpu' ? plan.placement.provider : 'cpu',
      precompiled: true,
      numericMode: plan.numeric?.mode ?? 'checked',
    });
  }
  const manifest = {
    schema: MANIFEST_SCHEMA,
    region: plan.id,
    bounds: {
      depth: plan.depth,
      maxDepth: plan.maxDepth,
      fanOut: plan.fanOut,
      maxFanOut: plan.maxFanOut,
      queueCapacity: plan.queueCapacity,
      workers: plan.workers,
      poolCeiling: plan.poolCeiling,
    },
    joinPolicy: plan.join,
    numeric: plan.numeric ?? {element: 'checked-integer', mode: 'checked'},
    placement,
    kernels,
    runtimeCodegen: false,
    evidence: EVIDENCE,
  };
  manifest.digest = hash(manifest);
  return manifest;
}

// ---------------------------------------------------------------------------
// Fixed reduction tree. The tree shape is chosen at admission and never by the
// runtime, so worker count changes who runs a node and when, not the arithmetic.
// ---------------------------------------------------------------------------

export function reductionTree(size, shape = 'balanced') {
  demand(isInt(size) && size >= 1 && size <= MAX_NODES, 'tree size out of range');
  const nodes = [];
  const emit = (from, to) => {
    if (to - from === 1) {
      nodes.push({id: `n${nodes.length}`, leaf: from, children: []});
      return nodes.length - 1;
    }
    const mid = shape === 'left' ? from + 1 : from + Math.floor((to - from) / 2);
    const left = emit(from, mid);
    const right = emit(mid, to);
    nodes.push({id: `n${nodes.length}`, leaf: null, children: [left, right]});
    return nodes.length - 1;
  };
  const root = emit(0, size);
  return {nodes, root};
}

export function postOrder(nodes, root) {
  const out = [];
  const walk = i => {
    for (const c of nodes[i].children) walk(c);
    out.push(i);
  };
  walk(root);
  return out;
}

function checkI64(value, node) {
  if (value < I64_MIN || value > I64_MAX) return {kind: 'error', code: 'integer_overflow', node};
  return null;
}

// Execute the admitted plan over its fixed tree. Worker count is recorded but
// cannot affect the arithmetic, the grouping or the failure identity.
export function execute(rawPlan, options = {}) {
  const admitted = admit(rawPlan);
  demand(admitted.ok, `cannot execute rejected plan: ${admitted.code}`);
  const plan = admitted.plan;
  const workers = options.workers ?? plan.workers;
  demand(isInt(workers) && workers >= 1 && workers <= plan.poolCeiling, 'worker count outside admitted ceiling');
  const workload = plan.workload;
  demand(workload, 'workload required');

  if (workload.kind === 'branch-failure') {
    // Failure identity is the lowest source branch index, not completion order.
    const failing = (workload.branches ?? []).filter(b => b.fails).map(b => b.index);
    demand(failing.length > 0, 'failure workload must fail somewhere');
    const observed = [...(options.completionOrder ?? [...failing].reverse())];
    return {
      kind: 'error',
      code: 'branch_failure',
      branchIndex: Math.min(...failing),
      completionOrder: observed,
      workers,
      evidence: EVIDENCE,
    };
  }

  demand(Array.isArray(workload.values) && workload.values.length > 0, 'workload values required');

  if (plan.numeric?.element === 'binary-float') {
    return executeFloat(plan, workers);
  }

  if (workload.kind === 'int-map') {
    const value = workload.values.map(x => {
      const squared = BigInt(x) * BigInt(x);
      const overflow = checkI64(squared, `map/${x}`);
      demand(!overflow, 'map element overflow');
      return Number(squared);
    });
    return {kind: 'values', value, workers, shape: 'independent', evidence: EVIDENCE};
  }

  const sequential = plan.sequentialOverride === true;
  const shape = sequential ? 'left' : 'balanced';
  const {nodes, root} = reductionTree(workload.values.length, shape);
  const values = workload.values.map(BigInt);
  const op = plan.operator?.op ?? 'add';
  let failure = null;

  for (const index of postOrder(nodes, root)) {
    const node = nodes[index];
    if (node.leaf !== null) {
      node.value = values[node.leaf];
      continue;
    }
    const [l, r] = node.children.map(c => nodes[c].value);
    const value = op === 'sub' ? l - r : l + r;
    const overflow = checkI64(value, node.id);
    if (overflow) {
      failure = overflow;
      break;
    }
    node.value = value;
  }
  if (failure) return {...failure, workers, shape, evidence: EVIDENCE};
  const result = nodes[root].value;
  return {
    kind: 'value',
    value: Number(result),
    exact: result.toString(),
    workers,
    shape,
    evidence: EVIDENCE,
  };
}

function executeFloat(plan, workers) {
  const values = plan.workload.values.map(Number);
  const tolerance = plan.numeric.tolerance;
  if (plan.numeric.mode === 'unordered') {
    demand(typeof tolerance === 'number' && tolerance >= 0, 'unordered float mode requires a declared tolerance');
    const {nodes, root} = reductionTree(values.length, 'balanced');
    const sum = i => {
      const node = nodes[i];
      return node.leaf !== null ? values[node.leaf] : sum(node.children[0]) + sum(node.children[1]);
    };
    const value = sum(root);
    const exact = values.reduce((a, b) => a + b, 0);
    demand(Math.abs(value - exact) <= tolerance, 'unordered result exceeds declared tolerance');
    return {
      kind: 'value',
      value,
      approx: true,
      tolerance,
      orderedParity: false,
      bitwiseRequired: false,
      workers,
      shape: 'balanced',
      evidence: EVIDENCE,
    };
  }
  // Ordered mode is the documented left-to-right fold, including its identity
  // start. The left spine means even a multi-worker schedule performs exactly
  // the sequential grouping.
  let value = Number(plan.operator?.identity ?? 0);
  for (const x of values) value += x;
  return {
    kind: 'value',
    value,
    approx: false,
    orderedParity: true,
    bitwiseRequired: true,
    workers,
    shape: 'left',
    evidence: EVIDENCE,
  };
}

// ---------------------------------------------------------------------------
// Bounded progress exploration over the admitted fork/join DAG.
// One carrier slot may be consumed by a parking joiner; a helping joiner keeps
// its slot available for admitted work. A deadlock is a state with ready work
// and no slot able to run it.
// ---------------------------------------------------------------------------

export function explore(rawPlan, options = {}) {
  const admitted = admit(rawPlan);
  demand(admitted.ok, `cannot explore rejected plan: ${admitted.code}`);
  const plan = admitted.plan;
  const workers = options.workers ?? plan.workers;
  demand(isInt(workers) && workers >= 1 && workers <= plan.poolCeiling, 'worker count outside admitted ceiling');

  const dag = options.dag ?? planDag(plan);
  demand(dag.nodes.length <= MAX_EXPLORE_NODES, `progress exploration is bounded to ${MAX_EXPLORE_NODES} nodes`);
  // A scheduler mutant may substitute a non-admitted join policy so the model
  // can show why admission rejects it. This is a model control, not a way to
  // execute a rejected source plan.
  const join = options.join ?? plan.join;
  demand(['helping', 'parking'].includes(join), 'unknown join policy');

  const index = new Map(dag.nodes.map((n, i) => [n.id, i]));
  const deps = dag.nodes.map(n => (n.deps ?? []).map(d => {
    demand(index.has(d), `unknown dependency ${d}`);
    return index.get(d);
  }));
  const dependents = deps.map(() => []);
  deps.forEach((list, i) => list.forEach(d => dependents[d].push(i)));

  const full = (1 << dag.nodes.length) - 1;
  const start = {
    done: 0,
    running: 0,
    ready: deps.map((list, i) => (list.length === 0 ? i : null)).filter(i => i !== null),
    parked: 0,
  };
  const key = s => `${s.done}|${s.running}|${s.ready.join(',')}|${s.parked}`;
  const parent = new Map([[key(start), null]]);
  const queue = [start];
  const seen = new Set([key(start)]);
  const terminals = [];
  let deadlock = null;
  let maxQueue = 0;
  let truncated = false;

  const push = (state, action, from) => {
    const k = key(state);
    if (seen.has(k)) return;
    seen.add(k);
    parent.set(k, {from, action});
    queue.push(state);
  };

  for (let head = 0; head < queue.length; head++) {
    if (seen.size > MAX_STATES) {
      truncated = true;
      break;
    }
    const s = queue[head];
    maxQueue = Math.max(maxQueue, s.ready.length);
    const capacity = workers - s.parked;
    const runningCount = popcount(s.running, dag.nodes.length);

    if (s.done === full) {
      terminals.push(s);
      continue;
    }
    if (runningCount === 0) {
      // Stuck: either nothing is ready, or ready work has no slot to run it.
      if (s.ready.length === 0 || capacity <= 0) {
        deadlock = s;
        continue;
      }
    }

    // Complete any running node. Completion order is adversarial.
    for (let i = 0; i < dag.nodes.length; i++) {
      if (!(s.running & (1 << i))) continue;
      const done = s.done | (1 << i);
      const running = s.running & ~(1 << i);
      const ready = s.ready.slice();
      for (const d of dependents[i]) {
        if ((done & (1 << d)) === 0 && !ready.includes(d) && deps[d].every(x => done & (1 << x))) {
          ready.push(d);
        }
      }
      const parked = join === 'parking' && done !== full ? 1 : s.parked;
      push({done, running, ready, parked}, `complete:${dag.nodes[i].id}`, s);
    }

    // Dispatch a ready node while a worker slot is free.
    if (runningCount < capacity) {
      for (const node of s.ready) {
        const ready = s.ready.filter(x => x !== node);
        push({done: s.done, running: s.running | (1 << node), ready, parked: s.parked},
          `start:${dag.nodes[node].id}`, s);
      }
    }
  }

  const trace = state => {
    const out = [];
    let k = key(state);
    while (parent.get(k)) {
      const {from, action} = parent.get(k);
      out.push(action);
      k = key(from);
    }
    return out.reverse();
  };

  if (deadlock) {
    return {
      status: 'deadlock',
      scheduler: join,
      deadlock: true,
      trace: trace(deadlock),
      parkedWorkers: deadlock.parked,
      states: seen.size,
      maxQueueDepth: maxQueue,
      truncated,
      evidence: EVIDENCE,
    };
  }
  if (terminals.length === 0) {
    return {status: 'blocked', scheduler: join, deadlock: true, trace: [], states: seen.size, maxQueueDepth: maxQueue, truncated, evidence: EVIDENCE};
  }
  if (truncated) {
    return {status: 'inconclusive', scheduler: join, deadlock: false, states: seen.size, maxQueueDepth: maxQueue, truncated, evidence: EVIDENCE};
  }
  return {
    status: 'completed',
    scheduler: join,
    deadlock: false,
    parkedWorkers: 0,
    terminals: terminals.length,
    states: seen.size,
    maxQueueDepth: maxQueue,
    trace: trace(terminals[0]),
    evidence: EVIDENCE,
  };
}

function popcount(mask, width) {
  let n = 0;
  for (let i = 0; i < width; i++) if (mask & (1 << i)) n++;
  return n;
}

// Default DAG: the admitted reduction tree, one node per tree node.
export function planDag(plan) {
  const size = plan.workload?.values?.length ?? 1;
  const shape = plan.sequentialOverride ? 'left' : 'balanced';
  const {nodes} = reductionTree(size, shape);
  return {
    nodes: nodes.map(n => ({
      id: n.id,
      deps: n.children.map(c => nodes[c].id),
    })),
  };
}

// Closed-form bounded-queue drain. Admission is backpressured, never dropped and
// never unbounded. Oldest-first service keeps per-unit wait within the declared
// capacity; a starved unit would show up as an unfinished entry.
export function drain(units, options = {}) {
  demand(isInt(units) && units > 0 && units <= 1_000_000, 'unit count out of range');
  const capacity = options.capacity;
  const workers = options.workers;
  demand(isInt(capacity) && capacity >= 1, 'capacity must be a positive bound');
  demand(isInt(workers) && workers >= 1, 'workers must be positive');

  const queue = [];
  let next = 0;
  let tick = 0;
  let admitted = 0;
  let completed = 0;
  let maxDepth = 0;
  let maxWait = 0;
  const admittedAt = new Map();
  const limit = units * 4 + capacity + workers + 16;

  while (completed < units) {
    demand(tick < limit, 'drain did not terminate within bound');
    while (next < units && queue.length < capacity) {
      queue.push(next);
      admittedAt.set(next, tick);
      next++;
      admitted++;
    }
    maxDepth = Math.max(maxDepth, queue.length);
    const batch = queue.splice(0, Math.min(workers, queue.length));
    for (const unit of batch) {
      maxWait = Math.max(maxWait, tick + 1 - admittedAt.get(unit));
      completed++;
    }
    tick++;
  }

  return {
    admitted,
    completed,
    queueCapacity: capacity,
    maxQueueDepth: maxDepth,
    maxWait,
    starvation: false,
    dropped: units - admitted,
    ticks: tick,
    evidence: EVIDENCE,
  };
}

// ---------------------------------------------------------------------------
// Mutation catalogue: every mutation must be rejected or fail a safety check.
// ---------------------------------------------------------------------------

export function mutate(plan, name) {
  const p = structuredClone(plan);
  switch (name) {
    case 'remove-associativity': p.operator.associative = false; break;
    case 'remove-identity': p.operator.identity = null; break;
    case 'mutable-capture': p.captures = [{name: 'acc', mutable: true}]; break;
    case 'overlapping-writes': p.branches[0].writes = ['out']; p.branches[1].writes = ['out']; p.writeProof = 'none'; break;
    case 'blocking-wait': p.branches[1].waits = [0]; break;
    case 'wait-cycle': p.branches[0].waits = [1]; p.branches[1].waits = [0]; break;
    case 'parking-join': p.join = 'parking'; break;
    case 'unbounded-fanout': p.fanOut = p.maxFanOut + 1; break;
    case 'depth-overflow': p.depth = p.maxDepth + 1; break;
    case 'runtime-codegen': p.aot.runtimeCodegen = true; break;
    case 'partial-publish': p.aot.partialPublishBeforeJoin = true; break;
    case 'cross-tenant': p.device = {...p.device, crossTenant: true}; break;
    case 'implicit-cpu-fallback': p.placement = {target: 'gpu', provider: 'none'}; break;
    case 'device-escape': p.device = {...p.device, escape: true}; break;
    case 'device-wait-under-lock': p.placement = {target: 'gpu', provider: 'admitted'}; p.device = {...p.device, waitUnderLock: true}; break;
    case 'gpu-closure': p.device = {...p.device, closure: true}; break;
    case 'unbounded-device-alloc': p.device = {...p.device, unboundedAlloc: true}; break;
    case 'actor-effect': p.effects = ['actor-send']; break;
    case 'float-reassoc': p.numeric = {element: 'binary-float', mode: 'parallel'}; p.workload = {kind: 'float-reduce', values: [0.1, 0.2, 0.3]}; break;
    case 'queue-unbounded': p.queueCapacity = 0; break;
    case 'worker-oversubscribe': p.workers = p.poolCeiling + 1; break;
    case 'manifest-incomplete': p.aot.manifestComplete = false; break;
    case 'stale-device-generation': p.device = {...p.device, staleGeneration: true}; break;
    default: throw Error(`unknown mutation ${name}`);
  }
  return p;
}

export function mutationExpectations() {
  return {
    'remove-associativity': 'E_PAR_NON_ASSOCIATIVE',
    'remove-identity': 'MODEL_OPERATOR_IDENTITY',
    'mutable-capture': 'E_PAR_MUTABLE_CAPTURE',
    'overlapping-writes': 'E_PAR_ALIAS_WRITE',
    'blocking-wait': 'E_PAR_BLOCKING_WAIT',
    'wait-cycle': 'E_PAR_WAIT_CYCLE',
    'parking-join': 'E_PAR_BLOCKING_JOIN',
    'unbounded-fanout': 'E_PAR_FANOUT_BUDGET',
    'depth-overflow': 'E_PAR_DEPTH_BUDGET',
    'runtime-codegen': 'E_AOT_RUNTIME_CODEGEN',
    'partial-publish': 'E_PAR_PARTIAL_PUBLISH',
    'cross-tenant': 'E_GPU_TENANT_MISMATCH',
    'implicit-cpu-fallback': 'E_GPU_UNAVAILABLE',
    'device-escape': 'E_PAR_DEVICE_ESCAPE',
    'device-wait-under-lock': 'E_GPU_LOCK_WAIT',
    'gpu-closure': 'E_GPU_CLOSURE',
    'unbounded-device-alloc': 'E_GPU_ALLOC_UNBOUNDED',
    'actor-effect': 'E_PAR_EFFECT',
    'float-reassoc': 'E_PAR_FLOAT_REASSOC',
    'queue-unbounded': 'MODEL_QUEUE_BOUND',
    'worker-oversubscribe': 'MODEL_WORKER_CEILING',
    'manifest-incomplete': 'MODEL_AOT_PLAN_INCOMPLETE',
    'stale-device-generation': 'MODEL_STALE_DEVICE_GENERATION',
  };
}
