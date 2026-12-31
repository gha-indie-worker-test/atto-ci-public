# Memory-order policy for versioned borrowing (research)

## Current prototype policy

The native reference implementation intentionally uses `memory_order_seq_cst` for:
- generation reads and publication;
- reader-slot claim/validation/release;
- writer admission and release;
- writer reader-slot scans.

Do not weaken these operations to acquire/release or relaxed as a cleanup or optimization. The code accesses non-atomic payload slots while readers may copy them, so lifetime publication and slot-reuse ordering are safety-critical.

## Why acquire/release is not an approved substitution

`acquire_release_litmus.mjs` records a candidate cross-object stale-observation outcome:

1. Reader observes generation 0.
2. Reader release-stores its pin and validates generation 0.
3. Writer 1 release-publishes generation 1.
4. Writer 2 acquire-loads generation 1, synchronizing with writer 1.
5. Writer 2 acquire-loads the separate reader-pin atomic and may still observe its initial value because it did not read-from the reader's release store.

The generation synchronization from writer 1 to writer 2 does not, by itself, create a happens-before edge from the reader's pin store to writer 2's pin scan. Acquire is not a global freshness guarantee. The SC total order forbids a pin load ordered after the pin store from observing the earlier initial value.

This litmus is a conservative memory-model argument, not a run of herd7/CDSChecker and not a complete formalization of the C++ standard. It is sufficient to reject an unproven acquire/release downgrade.

## Required proof before weakening

Any proposed weaker-order implementation must include:
1. A precise C++ abstract-machine or model-checker encoding, including reads-from, modification order, sequenced-before, synchronizes-with and happens-before.
2. A proof that a reader validated on generation G cannot have its slot reused before physical guard release.
3. A proof that a writer cannot miss a concurrent pin while also publishing/recycling the pinned generation.
4. Litmus tests for all reader-claim/publication/scan interleavings, including two consecutive publications and slot reuse.
5. Exact source revision, compiler version, target architecture and executable results.
6. A differential result against the SC baseline.

Until then, SC is the prototype's only admitted memory-order policy. This does not claim that SC is optimal or that the complete implementation is already proven data-race-free on every platform.

## Remaining lifetime/API caveats

- A `Replay` instance must outlive all its `Guard` values. The prototype diagnoses live guards at destruction in debug builds; C++ cannot enforce this relationship statically.
- Reader IDs are fixed slots; each slot can be held by at most one guard at a time.
- Writer admission uses a non-fair try-lock. Busy is an expected result; no starvation-freedom claim is made.
- The operation log is fixed at eight scalar operations over two fields. It is not a general mutation log for arbitrary object graphs or callback side effects.
