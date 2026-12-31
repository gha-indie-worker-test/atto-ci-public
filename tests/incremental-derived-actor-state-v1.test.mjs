// HOST_ONLY reference checks for language/incremental-derived-actor-state-v1.md.
// Run: node tests/incremental-derived-actor-state-v1.test.mjs
// Prints one JSON summary line; exits non-zero on any failure or surviving mutant.
// This exercises a model, not a compiler or actor runtime: no guest evidence.

import {
  CycleDetected,
  IncrementalRuntime,
  VersionedState,
  canon,
  freshEvaluate,
} from '../scripts/incremental-derived-actor-state-model.mjs';

const SEEDS = 400;
const TURNS = 30;

function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function checkModel(mutant = 'none', parts = { scenario: true, cyclesPanics: true, random: true }) {
  const stats = { incrementalEvaluations: 0, freshEvaluations: 0, unboundedIncremental: 0, unboundedFresh: 0, checks: 0, queries: 0, panics: 0, cycles: 0, midEvalCommits: 0, maxCache: 0 };
  const assert = (cond, label) => {
    stats.checks++;
    if (!cond) throw new Error(label);
  };

  // ---------------------------------------------- spec scenario (section 2)
  if (parts.scenario) {
    const state = new VersionedState({
      demand: new Map([['north', 4], ['south', 6]]),
      inventory: new Map([['a', 1], ['b', 1]]),
      prices: new Map([['a', 3], ['b', 5]]),
    });
    const sumKeys = (ctx, field, weight) =>
      ctx.keys(field).reduce((acc, k) => acc + ctx.get(field, k) * (weight ? ctx.get(weight, k) : 1), 0);
    const members = {
      forecast: (ctx) => sumKeys(ctx, 'demand'),
      cost: (ctx) => sumKeys(ctx, 'prices', 'inventory'),
      plan: (ctx) => (ctx.call('forecast') >= ctx.call('cost') ? 'expand' : 'hold'),
      price_of: (ctx, sku) => ctx.get('prices', sku),
    };
    const rt = new IncrementalRuntime(state, members, { mutant });
    const n = (name) => rt.evaluationsOf(name);
    assert(rt.get('plan') === 'expand' && rt.get('price_of', 'a') === 3 && rt.get('price_of', 'b') === 5, 'scenario values');
    assert(n('forecast') === 1 && n('cost') === 1 && n('plan') === 1 && n('price_of') === 2, 'scenario first evaluation');

    // INC-04 / INC-05: a price change re-runs cost and price_of("b") only.
    state.commit({ prices: new Map([['a', 3], ['b', 6]]) });
    assert(rt.get('price_of', 'a') === 3 && n('price_of') === 2, 'minimality: unread key');
    assert(rt.get('price_of', 'b') === 6 && n('price_of') === 3, 'invalidation: read key');
    assert(rt.get('plan') === 'expand' && n('cost') === 2 && n('forecast') === 1, 'minimality: independent member');

    // INC-07: cost recomputes to an equal value (prices swapped), plan does not re-run.
    const plansBefore = n('plan');
    state.commit({ prices: new Map([['a', 6], ['b', 3]]) });
    assert(rt.get('plan') === 'expand' && n('cost') === 3, 'cost recomputed after swap');
    assert(n('plan') === plansBefore, 'early cutoff');

    // A no-op write publishes no change set and re-runs nothing.
    const before = canon([...rt.evaluations]);
    state.commit({ prices: new Map([['b', 3], ['a', 6]]) });
    rt.get('plan');
    assert(canon([...rt.evaluations]) === before, 'no-op write');

    // IMM-I1 in miniature: published snapshots cannot be mutated.
    let blocked = false;
    try {
      state.snapshot(state.current).prices.set('a', 0);
    } catch {
      blocked = true;
    }
    assert(blocked, 'frozen snapshot');
  }

  // ---------------------------------------------- cycles (INC-I9) and panics (INC-14)
  if (parts.cyclesPanics) {
    const state = new VersionedState({ x: 0 });
    const members = {
      a: (ctx) => ctx.call('b'),
      b: (ctx) => ctx.call('a'),
      p: (ctx, k) => (ctx.field('x') === 1 ? ctx.call('p', k) : k),
      boom: (ctx) => {
        if (ctx.field('x') === 2) throw new Error('panic: x is 2');
        return ctx.field('x');
      },
    };
    const rt = new IncrementalRuntime(state, members, { mutant });
    for (const run of [() => rt.get('a'), () => freshEvaluate(state, members, 'a', [])]) {
      let cyc = false;
      try {
        run();
      } catch (e) {
        cyc = e instanceof CycleDetected;
      }
      assert(cyc, 'static cycle');
      stats.cycles++;
    }
    assert(rt.get('p', 7) === 7, 'no dynamic cycle at x=0');
    state.commit({ x: 1 });
    let dyn = false;
    try {
      rt.get('p', 7);
    } catch (e) {
      dyn = e instanceof CycleDetected;
    }
    assert(dyn, 'dynamic cycle');
    state.commit({ x: 2 });
    for (let i = 0; i < 2; i++) {
      let panicked = false;
      try {
        rt.get('boom');
      } catch (e) {
        panicked = /panic/.test(e.message);
      }
      assert(panicked, 'equivalence'); // a cached panic would return a value here
    }
    assert(rt.evaluationsOf('boom') === 2, 'panic caches nothing');
    state.commit({ x: 3 });
    assert(rt.get('boom') === 3, 'recovers after panic');
  }

  // ---------------------------------------------- randomized fresh-mode equivalence (INC-I1)
  if (!parts.random) return stats;
  const signature = [];
  for (let seed = 1; seed <= SEEDS; seed++) {
    signature.push(randomizedRun(seed, mutant, assert, stats));
  }
  // INC-I8: rerunning a seed reproduces results and evaluation counts exactly.
  for (const seed of [1, 7, 99]) {
    assert(randomizedRun(seed, mutant, assert, stats) === signature[seed - 1], 'determinism');
  }
  return stats;
}

// Random programs are ASTs interpreted identically in incremental and fresh mode.
const FIELDS = ['f0', 'f1', 'f2'];
const MAPS = ['m0', 'm1'];
const KEYS = ['k0', 'k1', 'k2', 'k3', 'k4'];

function randomProgram(rand, size) {
  const pick = (xs) => xs[Math.floor(rand() * xs.length)];
  const expr = (self, depth) => {
    const leaf = depth <= 0 || rand() < 0.3;
    if (leaf) {
      const r = rand();
      if (r < 0.25) return { op: 'field', f: pick(FIELDS) };
      if (r < 0.5) return { op: 'get', m: pick(MAPS), k: rand() < 0.4 ? '$arg' : pick(KEYS) };
      if (r < 0.6) return { op: 'has', m: pick(MAPS), k: pick(KEYS) };
      if (r < 0.7) return { op: 'size', m: pick(MAPS) };
      if (self > 0 && r < 0.95) return { op: 'call', g: Math.floor(rand() * self), arg: pick([...KEYS, '$arg']) };
      return { op: 'const', v: Math.floor(rand() * 4) };
    }
    const r = rand();
    if (r < 0.3) return { op: 'add', a: expr(self, depth - 1), b: expr(self, depth - 1) };
    if (r < 0.5) return { op: 'min', a: expr(self, depth - 1), b: { op: 'const', v: 1 + Math.floor(rand() * 4) } };
    if (r < 0.65) return { op: 'mod3', a: expr(self, depth - 1) };
    if (r < 0.9) return { op: 'if', c: expr(self, depth - 1), t: expr(self, depth - 1), e: expr(self, depth - 1) };
    return { op: 'panicIf', a: expr(self, depth - 1), at: 7 + Math.floor(rand() * 3) };
  };
  return Array.from({ length: size }, (_, g) => expr(g, 3));
}

function evalAst(ctx, ast, arg) {
  switch (ast.op) {
    case 'const':
      return ast.v;
    case 'field':
      return ctx.field(ast.f);
    case 'get':
      return ctx.get(ast.m, ast.k === '$arg' ? arg : ast.k) ?? 0;
    case 'has':
      return ctx.has(ast.m, ast.k) ? 1 : 0;
    case 'size':
      return ctx.keys(ast.m).length;
    case 'call':
      return ctx.call('g' + ast.g, ast.arg === '$arg' ? arg : ast.arg);
    case 'add':
      return evalAst(ctx, ast.a, arg) + evalAst(ctx, ast.b, arg);
    case 'min':
      return Math.min(evalAst(ctx, ast.a, arg), evalAst(ctx, ast.b, arg));
    case 'mod3':
      return evalAst(ctx, ast.a, arg) % 3;
    case 'if':
      return evalAst(ctx, ast.c, arg) > 1 ? evalAst(ctx, ast.t, arg) : evalAst(ctx, ast.e, arg);
    case 'panicIf': {
      const v = evalAst(ctx, ast.a, arg);
      if (v === ast.at) throw new Error('panic: value ' + v);
      return v;
    }
    default:
      throw new Error('bad op ' + ast.op);
  }
}

function randomWrites(rand, snap) {
  const writes = {};
  const n = 1 + Math.floor(rand() * 3);
  for (let i = 0; i < n; i++) {
    if (rand() < 0.4) {
      writes[FIELDS[Math.floor(rand() * FIELDS.length)]] = Math.floor(rand() * 5);
    } else {
      const m = MAPS[Math.floor(rand() * MAPS.length)];
      const next = new Map(writes[m] ?? snap[m]);
      const k = KEYS[Math.floor(rand() * KEYS.length)];
      if (rand() < 0.2) next.delete(k);
      else next.set(k, Math.floor(rand() * 5));
      writes[m] = next;
    }
  }
  return writes;
}

function outcome(run) {
  try {
    return { ok: canon(run()) };
  } catch (e) {
    return { err: e instanceof CycleDetected ? 'cycle' : e.message };
  }
}

function randomizedRun(seed, mutant, assert, stats) {
  const rand = mulberry32(seed);
  const program = randomProgram(rand, 3 + Math.floor(rand() * 6));
  const budget = [1, 2, 3, 5, Infinity][Math.floor(rand() * 5)];
  const members = Object.fromEntries(program.map((ast, g) => ['g' + g, (ctx, arg) => evalAst(ctx, ast, arg)]));
  const counted = Object.fromEntries(
    Object.entries(members).map(([k, body]) => [k, (ctx, arg) => (stats.freshEvaluations++, budget === Infinity && stats.unboundedFresh++, body(ctx, arg))]),
  );
  const initial = {};
  for (const f of FIELDS) initial[f] = Math.floor(rand() * 5);
  for (const m of MAPS) initial[m] = new Map(KEYS.filter(() => rand() < 0.7).map((k) => [k, Math.floor(rand() * 5)]));
  const state = new VersionedState(initial);
  const midEval = rand() < 0.3;
  let pendingCommit = false;
  const rt = new IncrementalRuntime(state, members, {
    budget,
    mutant,
    hooks: {
      // Snapshot consistency (INC-I6): commit while an evaluation is in flight.
      onEvaluate: () => {
        if (pendingCommit) {
          pendingCommit = false;
          state.commit(randomWrites(rand, state.snapshot(state.current)));
          stats.midEvalCommits++;
        }
      },
    },
  });
  const trace = [];
  for (let turn = 0; turn < TURNS; turn++) {
    if (turn > 0) state.commit(randomWrites(rand, state.snapshot(state.current)));
    const queries = 1 + Math.floor(rand() * 4);
    for (let q = 0; q < queries; q++) {
      const name = 'g' + Math.floor(rand() * program.length);
      const arg = KEYS[Math.floor(rand() * KEYS.length)];
      const rev = state.current;
      pendingCommit = midEval && rand() < 0.3;
      const inc = outcome(() => rt.get(name, arg));
      pendingCommit = false;
      const fresh = outcome(() => freshEvaluate(state, counted, name, [arg], rev));
      assert(canon(inc) === canon(fresh), 'equivalence');
      assert(rt.cache.size <= budget, 'budget');
      stats.queries++;
      if (inc.err && inc.err !== 'cycle') stats.panics++;
      stats.maxCache = Math.max(stats.maxCache, rt.cache.size);
      trace.push(canon(inc));
    }
  }
  for (const n of rt.evaluations.values()) {
    stats.incrementalEvaluations += n;
    if (budget === Infinity) stats.unboundedIncremental += n;
  }
  return canon([trace, [...rt.evaluations].sort()]);
}

// ---------------------------------------------------------------- run

const result = checkModel();
// Correctness mutants must be caught by the randomized fresh-mode comparison
// alone; minimality mutants (still correct, but recompute too much) by the
// scenario's evaluation counters.
const RANDOM_ONLY = { scenario: false, cyclesPanics: false, random: true };
const SCENARIO_ONLY = { scenario: true, cyclesPanics: false, random: false };
const controls = [
  ['miss_key_dep', RANDOM_ONLY, 'equivalence'],
  ['iterate_as_key', RANDOM_ONLY, 'equivalence'],
  ['no_call_dep', RANDOM_ONLY, 'equivalence'],
  ['cutoff_always', RANDOM_ONLY, 'equivalence'],
  ['cache_panic', RANDOM_ONLY, 'equivalence'],
  ['field_level_only', SCENARIO_ONLY, 'minimality: unread key'],
  ['no_cutoff', SCENARIO_ONLY, 'early cutoff'],
];
const detected = [];
for (const [mutant, parts, expected] of controls) {
  let caught = null;
  try {
    checkModel(mutant, parts);
  } catch (e) {
    caught = e.message;
  }
  if (caught === null) throw new Error('surviving mutant: ' + mutant);
  if (caught !== expected) throw new Error(`mutant ${mutant} caught by '${caught}', expected '${expected}'`);
  detected.push(mutant);
}
console.log(JSON.stringify({ ...result, seeds: SEEDS, turnsPerSeed: TURNS, detectedMutants: detected }));
