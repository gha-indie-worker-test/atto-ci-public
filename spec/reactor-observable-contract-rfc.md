# RFC: reactor-independent I/O performance contract (draft)

This is an additive proposal for review, not an implementation claim or a replacement for existing async, select, ownership, actor-turn or NIO contracts. Vert.x-style locality and non-parking I/O motivate the design; platform-specific scheduling remains an implementation choice.

## Observable invariants
1. Synchronous-looking I/O may suspend the logical task, not park a shared reactor. Unknown foreign effects must be conservatively classified; worker offload must have bounded admission. CPU-heavy work must yield at legal safepoints or be isolated.
2. An operation carries immutable identity and generation. The first terminal decision wins; cancellation may publish a logical result before physical retirement, but memory and credits remain charged until the producer can no longer touch them.
3. Each queue has independent item and byte budgets. Admission reserves both before publication; rejection has no side effects on ownership unless an existing explicit consuming contract says otherwise. A full DATA lane cannot consume reserved supervisor CONTROL capacity.
4. Affinity is an optimization, not a synchronization proof. Moving an actor or connection requires no live conflicting state borrow and explicit treatment of thread-affine resources; preserve per-sender ordering where the existing protocol guarantees it.
5. A bounded executor must reject or suspend explicitly. Never execute rejected blocking work inline on the reactor. Drop/coalesce is opt-in only.

## Evidence before declaring parity
- Compare slow-reader, saturated worker, partial-write, cancel/late-completion, and stop/drain traces with exact compiler/runtime revisions.
- Record maximum resident bytes, queued bytes, reactor lag, allocations, copies, and p99/p99.9 response latency with correctness and failure counts.
- Distinguish unsupported, model-only, host reference and actual guest-executed evidence. JVM JIT, native AOT, browser and Node are different profiles.
- No new source keyword, public API spelling or scheduler topology is mandated by this RFC. Reconcile with existing single-flight actor and dynamic select specifications before normative adoption.

## Open questions
Exact budget defaults, platform capability negotiation, migration policy and the boundary between per-connection tasks and actors require implementation measurements. A deadline or cooperative budget is not by itself a hard real-time guarantee.
