# Draft proposal: incremental versioned computation v1

AI-authored proposal (OpenAI ChatGPT). Tracks #1063, #1066 and #1065. Not normative until accepted.

## Semantics
An incremental function denotes the same mathematical function as its ordinary full-evaluation counterpart. Proposed syntax: `incremental fnc revenue(orders: ZSet<Order>) -> decimal`. The compiler must either lower supported operators to AOT delta processing or explicitly report a full-recomputation strategy. No interpreter or runtime code generation.

A version identifies an immutable logical input snapshot. A cache key includes function semantic identity, type instantiation, input versions and relevant deterministic environment. Capture actual reads, including absent keys and range predicates; invalidate on changes to any observed dependency. Unobserved inputs must not invalidate independent nodes. Publish output, read set and version atomically; cancellation or failure leaves the previous committed version visible.

ZSet weights are signed integers; zero weights are absent. Addition consolidates equal keys. Retraction is negative addition. Join multiplies weights and consolidates results. Numeric overflow and equality follow declared types; floating-point reordering requires explicit permission. Recursive operators require a defined fixed-point semantics and termination policy; unsupported recursion uses explicit fallback or rejection.

## Ownership and effects
Shared copy! views forbid writes while readers exist; copy!! creates independent owned values. Persistent updates allocate new paths and share only immutable nodes. Retire unreachable nodes via compiler-managed reclamation, including cancellation and branch deletion. Cycles require an explicit ownership strategy, not tracing GC. Reject untracked mutable reads and nondeterministic effects; journaled effects require separate replay semantics.

## Acceptance
Test insertions, retractions, duplicates, absent-key invalidation, recursive edge removal, branch isolation, cache publication crashes and reclamation. Compare each committed result with full evaluation. Measure reused nodes and allocation counts independently of correctness. Coordinate conformance #2385 and common-source #493. No implementation or parity claim.
