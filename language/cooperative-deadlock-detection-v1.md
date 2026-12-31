# Cooperative deadlock detection v1

**Status: TARGET.** This specifies admission and failure for supported cooperative waits. Backend support and execution evidence are per wait kind.

## Compile-time prevention

The compiler must reject suspension under a live mutex guard, including `rt cooperate`, a syntactically ready `await`, and a call with unproved parking effects. Reject nested acquisition unless the backend implements and checks a deadlock-safe ordering contract. Reject a statically established self-request whose reply can only come from a later turn of the same serial actor.

These rules use resolved effects and guard/actor identity. Aliasing, helper calls and lowering must preserve them. An unsupported wait feature must fail before executable emission with its unsupported-feature diagnostic.

## Admission of a pending wait

An uncontended lock or ready result uses its normal fast path. For a pending lock, save the logical continuation and queue a bounded waiter. Release the carrier to run eligible work. A successful handoff, cancellation or failure settles the original ticket exactly once. `rt cooperate` requeues runnable work and creates no wait dependency.

Track an edge from the waiting **logical execution** to the execution whose action is required to satisfy the wait. Authenticate both identities with their owning scheduler/isolation domain and incarnation. The source ticket also carries a wait epoch. OS threads, reusable actor slots and individual carrier dispatch IDs are insufficient identities.

For an admitted wait with one authoritative, mandatory producer, validate its pending state and check the new edge under the same arbitration that publishes the wait. Follow existing mandatory edges from the producer. A path back to the requester proves a cycle, including the direct self-edge. Reject the cycle-closing wait with `DeadlockDetectedError` at the source boundary and record a bounded, authorized witness. A separate runnable task can make progress while a subset of tasks is deadlocked, so detection cannot depend on a globally idle scheduler.

An exclusive mutex owner, an exact Future producer, and a serial actor reply trapped behind an occupied turn can supply such dependencies. Record the dependency across wait kinds when both endpoints are known. When a dependency changes while parked, such as after a mutex handoff, revalidate affected edges in the same arbitration before publishing their new targets. Remove edges on grant, completion, cancellation, timeout, STOP and failed admission. A stale ticket cannot change a newer edge.

The traversal and storage must be bounded. Report resource exhaustion separately from a proven cycle and roll back the attempted wait. Never park a carrier, call guest code, or publish guest callbacks under wait-graph arbitration. Resolve the rejected operation through its normal failure/cleanup path. Active guards retain their owners until ordinary lexical cleanup or proven retirement.

## Detection limits

Only mandatory dependencies for normal completion enter the v1 cycle proof. A timer, an externally completed Future, a channel with unknown peers, or a select with an independent completion alternative may still wake. Cancellation or an aborting deadline can break a cycle and must settle its own ticket. A timeout, long wait, missing graph edge or empty ready queue cannot establish a deadlock. Report timeouts and incomplete observability separately. The v1 rule does not certify liveness, fairness, remote-actor progress or arbitrary native/foreign locks.

## Conformance

The [platform conformance contract](https://github.com/atto-lang/atto-platform-conformance/blob/main/contracts/cooperative-deadlock-v1.json) defines compile-time and runtime probes. It includes lock contention with unrelated progress, self and multi-execution cycles, mixed wait kinds, ready and alternative paths, handoff and stale ticket races, and bounded admission. An executed host test or reference model certifies only its own scope. A guest claim requires executed source, original compiler/artifact identity, and diagnostics or trace evidence on that backend.
