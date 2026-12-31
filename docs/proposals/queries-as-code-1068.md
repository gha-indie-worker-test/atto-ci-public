# Proposed query semantics
- query fnc permits deterministic computation and tracked reads against one immutable snapshot; reject transitive untracked I/O, writes, clocks and randomness unless supplied as explicit versioned inputs.
- incremental query fnc must preserve full recomputation equivalence; unsupported delta lowering falls back to recomputation.
- Track point reads including absence, range reads including empty ranges, and predicate dependencies conservatively. Replace dynamic read sets atomically with published results.
- Transactional functions validate read/write conflicts including phantoms; serializable profile requires a serial history. Retry bodies cannot perform irreversible effects. Commit outbox records atomically; external delivery is at least once with idempotency keys.
- Consistent subscription groups publish results from one committed snapshot or explicit failure, never mixed epochs.
- Branch identities and authorization scope participate in cache keys. Snapshot leases, bounded queues and deterministic reclamation are mandatory.
- Preserve full AOT, zero-GC, actor isolation and single/multithread parity. Syntax is provisional pending grammar reconciliation.

Tracking issue: #1068
AI-assisted: GPT-6.2.
