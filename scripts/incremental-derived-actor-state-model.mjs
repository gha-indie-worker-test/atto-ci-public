// HOST_ONLY reference model for language/incremental-derived-actor-state-v1.md.
//
// It is an executable statement of the intended semantics, not an actor
// runtime and not evidence that any compiler implements them. It models:
//   - versioned actor state: immutable revisions with exact change sets,
//     refined to key level for persistent maps (immutable-versioned-actor-state-v1 IMM-I5..I7)
//   - incremental members: pure functions of one revision plus other members,
//     memoized by canonical argument keys
//   - dynamic dependency recording (field, map key, whole map, member call)
//   - demand-driven verification with early cutoff on structural equality
//   - snapshot-consistent evaluation, bounded LRU caches, panics, cycles
//
// `mutant` deliberately breaks one rule so tests can show they detect it.

export class CycleDetected extends Error {
  constructor(path) {
    super('CycleDetected: ' + path.join(' -> '));
    this.name = 'CycleDetected';
  }
}

// ---------------------------------------------------------------- values

/** Canonical encoding: deterministic, independent of insertion order. */
export function canon(value) {
  if (value instanceof Map) {
    return '{M' + [...value.keys()].sort().map((k) => JSON.stringify(k) + ':' + canon(value.get(k))).join(',') + '}';
  }
  if (Array.isArray(value)) return '[' + value.map(canon).join(',') + ']';
  if (value !== null && typeof value === 'object') {
    return '{' + Object.keys(value).sort().map((k) => JSON.stringify(k) + ':' + canon(value[k])).join(',') + '}';
  }
  return JSON.stringify(value);
}

export const equal = (a, b) => canon(a) === canon(b);

// ---------------------------------------------------------------- state

/**
 * Versioned actor state. Revision 0 is the initial state. A committed turn
 * produces revision r+1 and records, per input, the revision it last changed.
 * Map-valued fields are tracked per key and as a whole (size/iteration).
 */
export class VersionedState {
  constructor(initial) {
    this.revisions = [freezeState(initial)];
    this.fieldChangedAt = new Map(); // field -> rev
    this.keyChangedAt = new Map(); // field\u0000key -> rev
    this.shapeChangedAt = new Map(); // field -> rev (keys added/removed or any entry change)
    for (const f of Object.keys(initial)) {
      this.fieldChangedAt.set(f, 0);
      this.shapeChangedAt.set(f, 0);
    }
  }

  get current() {
    return this.revisions.length - 1;
  }

  snapshot(rev) {
    return this.revisions[rev];
  }

  /** Apply writes `{field: value}`; a failing turn (throws) publishes nothing. */
  commit(writes) {
    const prev = this.revisions[this.current];
    const next = { ...prev };
    const rev = this.current + 1;
    const changes = [];
    for (const [field, value] of Object.entries(writes)) {
      if (!(field in prev)) throw new Error('unknown state field ' + field);
      const frozen = freezeValue(value);
      if (equal(prev[field], frozen)) continue; // no-op write is not a change
      next[field] = frozen;
      changes.push(field);
    }
    if (changes.length === 0) return { rev: this.current, changes: [] };
    for (const field of changes) {
      this.fieldChangedAt.set(field, rev);
      const before = prev[field];
      const after = next[field];
      if (before instanceof Map && after instanceof Map) {
        const keys = new Set([...before.keys(), ...after.keys()]);
        for (const k of keys) {
          if (!before.has(k) || !after.has(k) || !equal(before.get(k), after.get(k))) {
            this.keyChangedAt.set(field + '\u0000' + k, rev);
          }
        }
      } else {
        // Type change or scalar field: every key-level reader is affected.
        this.keyChangedAt.set(field + '\u0000*', rev);
      }
      this.shapeChangedAt.set(field, rev);
    }
    this.revisions.push(Object.freeze(next));
    return { rev, changes };
  }

  keyChanged(field, key) {
    return Math.max(
      this.keyChangedAt.get(field + '\u0000' + key) ?? 0,
      this.keyChangedAt.get(field + '\u0000*') ?? 0,
    );
  }
}

function freezeValue(v) {
  if (v instanceof Map) return new FrozenMap(v);
  return v;
}

function freezeState(initial) {
  const out = {};
  for (const [k, v] of Object.entries(initial)) out[k] = freezeValue(v);
  return Object.freeze(out);
}

/** A read-only Map view: writes through it are impossible (IMM-I1 in miniature). */
class FrozenMap extends Map {
  constructor(entries) {
    super(entries);
    this.frozen = true;
  }
  set(k, v) {
    if (this.frozen) throw new TypeError('frozen map');
    return super.set(k, v);
  }
  delete() {
    throw new TypeError('frozen map');
  }
  clear() {
    throw new TypeError('frozen map');
  }
}

// ---------------------------------------------------------------- runtime

/**
 * members: { name: (ctx, ...args) => value }
 * Bodies may only read through ctx: field, get, has, keys, call.
 */
export class IncrementalRuntime {
  constructor(state, members, { budget = Infinity, mutant = 'none', hooks = {} } = {}) {
    this.state = state;
    this.members = members;
    this.budget = budget;
    this.mutant = mutant;
    this.hooks = hooks;
    this.cache = new Map(); // key -> entry
    this.evaluations = new Map(); // member name -> count of body executions
    this.stack = [];
    this.tick = 0;
  }

  static key(name, args) {
    return name + '(' + args.map(canon).join(',') + ')';
  }

  /** Demand a member at the current revision. */
  get(name, ...args) {
    return this.demand(name, args, this.state.current).value;
  }

  evaluationsOf(name) {
    return this.evaluations.get(name) ?? 0;
  }

  // Returns the up-to-date entry for (name,args) at revision rev.
  demand(name, args, rev) {
    const key = IncrementalRuntime.key(name, args);
    if (this.stack.includes(key)) throw new CycleDetected([...this.stack, key]);
    const cached = this.cache.get(key);
    // Actors are turn-serialized: while one evaluation reads revision `rev`, no
    // entry can have been verified at a newer revision. A commit that lands
    // mid-evaluation (the snapshot-consistency case) is only demanded later.
    if (cached && cached.verifiedAt > rev) throw new Error('model invariant: entry verified ahead of evaluation');
    if (cached && cached.verifiedAt === rev) return this.touch(key, cached);
    if (cached && cached.computedFor <= rev && this.depsUnchanged(cached, rev)) {
      cached.verifiedAt = rev;
      return this.touch(key, cached);
    }
    return this.recompute(name, args, rev, key, cached);
  }

  depsUnchanged(entry, rev) {
    if (this.mutant === 'cutoff_always') return true;
    for (const dep of entry.deps) {
      if (this.depChangedSince(dep, entry.verifiedAt, rev)) return false;
    }
    return true;
  }

  depChangedSince(dep, since, rev) {
    const s = this.state;
    switch (dep.kind) {
      case 'field':
        return s.fieldChangedAt.get(dep.field) > since;
      case 'key':
        return s.keyChanged(dep.field, dep.key) > since;
      case 'shape':
        return s.shapeChangedAt.get(dep.field) > since;
      case 'call': {
        // Bring the callee up to date first; it changed only if its value did.
        const callee = this.demand(dep.name, dep.args, rev);
        return callee.changedAt > since;
      }
      default:
        throw new Error('unknown dependency ' + dep.kind);
    }
  }

  recompute(name, args, rev, key, previous) {
    const body = this.members[name];
    if (!body) throw new Error('unknown member ' + name);
    const deps = [];
    const snap = this.state.snapshot(rev);
    const record = (dep) => {
      if (this.mutant === 'field_level_only' && (dep.kind === 'key' || dep.kind === 'shape')) {
        deps.push({ kind: 'field', field: dep.field });
        return;
      }
      deps.push(dep);
    };
    const ctx = {
      revision: rev,
      field: (f) => {
        record({ kind: 'field', field: f });
        return snap[f];
      },
      get: (f, k) => {
        if (this.mutant !== 'miss_key_dep') record({ kind: 'key', field: f, key: k });
        const m = snap[f];
        return m instanceof Map ? (m.has(k) ? m.get(k) : null) : null;
      },
      has: (f, k) => {
        record({ kind: 'key', field: f, key: k });
        const m = snap[f];
        return m instanceof Map && m.has(k);
      },
      keys: (f) => {
        if (this.mutant !== 'iterate_as_key') record({ kind: 'shape', field: f });
        const m = snap[f];
        return m instanceof Map ? [...m.keys()].sort() : [];
      },
      call: (callee, ...calleeArgs) => {
        const entry = this.demand(callee, calleeArgs, rev);
        if (this.mutant !== 'no_call_dep') record({ kind: 'call', name: callee, args: calleeArgs });
        return entry.value;
      },
    };

    this.stack.push(key);
    let value;
    try {
      this.evaluations.set(name, this.evaluationsOf(name) + 1);
      this.hooks.onEvaluate?.(name, args, rev);
      value = body(ctx, ...args);
    } catch (error) {
      if (this.mutant === 'cache_panic') {
        this.store(key, { value: undefined, deps, verifiedAt: rev, computedFor: rev, changedAt: rev });
      } else {
        this.cache.delete(key); // a panicking evaluation caches nothing
      }
      throw error;
    } finally {
      this.stack.pop();
    }
    const unchanged = previous !== undefined && equal(previous.value, value);
    const entry = {
      value,
      deps,
      verifiedAt: rev,
      computedFor: rev,
      changedAt: unchanged && this.mutant !== 'no_cutoff' ? previous.changedAt : rev,
    };
    return this.store(key, entry);
  }

  store(key, entry) {
    this.cache.delete(key);
    this.cache.set(key, entry);
    entry.lastUse = ++this.tick;
    while (this.cache.size > this.budget) {
      // Deterministic LRU eviction: least recent use, ties impossible (monotone tick).
      let victim = null;
      for (const [k, e] of this.cache) {
        if (this.stack.includes(k)) continue; // never evict an entry under evaluation
        if (victim === null || e.lastUse < this.cache.get(victim).lastUse) victim = k;
      }
      if (victim === null) break;
      this.cache.delete(victim);
    }
    return entry;
  }

  touch(key, entry) {
    entry.lastUse = ++this.tick;
    return entry;
  }
}

/** Fresh mode: evaluate from scratch on one revision, no reuse at all. */
export function freshEvaluate(state, members, name, args, rev = state.current, stack = []) {
  const key = IncrementalRuntime.key(name, args);
  if (stack.includes(key)) throw new CycleDetected([...stack, key]);
  const snap = state.snapshot(rev);
  const ctx = {
    revision: rev,
    field: (f) => snap[f],
    get: (f, k) => (snap[f] instanceof Map && snap[f].has(k) ? snap[f].get(k) : null),
    has: (f, k) => snap[f] instanceof Map && snap[f].has(k),
    keys: (f) => (snap[f] instanceof Map ? [...snap[f].keys()].sort() : []),
    call: (callee, ...a) => freshEvaluate(state, members, callee, a, rev, [...stack, key]),
  };
  return members[name](ctx, ...args);
}
