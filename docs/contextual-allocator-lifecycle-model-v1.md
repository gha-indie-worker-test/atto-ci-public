# Contextual allocator lifecycle reference model

Run `node tests/contextual-allocator-lifecycle-model-v1.mjs`.

Companion to atto-spec#294, Rust #759 and LLVM #1170. This is a finite
transition-system reference, not proof of an actual allocator, compiler or
native binary. One arena owner, one borrowed contextual handle, one in-flight
construction, three sequentially initialized owned fields and generations
0..2. Revocation occurs only at quiescence. An exhausted generation retires
rather than wraps. No concurrent in-flight retirement, multiple handles,
actual byte quotas or FFI are represented.

Expected invariant: binding has no allocation effect; invocation requires
live current-generation same-owner authority; charge iff a transaction or live
object exists; publication requires all fields initialized; rollback/destroy
clean up in reverse order and release reservation once; OOM changes no state
and cannot fall back; normal close denies an outstanding borrowed context.
BFS exhausts all reachable states, with shortest counterexample traces for
nine intentionally unsafe transition mutations.

The baseline explored 67 states, 102 admitted transitions and 836 denied
transitions. All nine mutants were detected in the authoring V8 execution.
No compiler or guest execution is implied. The native/runtime proof must
connect each operation to a typed HIR/MIR event, an authenticated allocator
generation and owner, checked quota, exact rollback, and actual allocation
instrumentation. The shared contextual fixture corpus #710 and existing
allocation receipt gate remain independent. All allocator-backed compiler
profiles NOT_EXECUTED; do not label these results zero-GC/AOT certification.

## Two-handle interleavings

Run `node tests/contextual-allocator-interleaving-model-v1.mjs`.
Two distinct borrowed handles, two transactions, two fields each, quota three
units, each reservation one or two units. Explore suspension/resume, cancellation,
retirement, drop and generation exhaustion as atomic interleaving transitions.
881 reachable states, 3,856 admitted transitions, 21,693 denied transitions;
654 states have overlapping reservations, 110 retirement states each admit a
cleanup schedule to close. Ten injected mutants detected. Conditional progress
means existence of a drain schedule, not starvation freedom or a proof of
real atomic synchronization. Retirement atomically fences active transactions
and transitions them to rollback; a real concurrent runtime must implement
that linearization and prove equivalent cleanup, no use-after-free, and safe
handling of delayed continuations. No compiler or runtime guest execution.

## Capture order finite oracle

The capture-order oracle enumerates every permutation of 1–8 named context fields and every first-fault position in the context and two ordinary argument evaluations, including no fault. Separate direct and stored lowerings are checked against the lexical prefix and schema-slot oracle. 46,233 permutations, 501,578 cases; all four injected mutations detected (canonical-order evaluation, ordinary-first evaluation, repeated binding, and wrong slot assignment). Host model only; not compiler or guest evidence. The interleaving model imports the oracle so the existing pinned host-model gate executes it.
