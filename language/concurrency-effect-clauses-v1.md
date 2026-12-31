# Concurrency effect clauses and progress safety v1

Status: DRAFT TARGET, owner-directed syntax examples; implementation and guest evidence NOT_EXECUTED.

Extends [functions and effects](../spec/03-functions-and-effects.md), [effects and lifetimes](../spec/23-effects-and-lifetimes.md), [flexible headers](java-style-failure-signature-bodies-v1.md), [suspension aliases](susp-effect-shorthand-v1.md), [shared ownership](shared-ownership-and-guards-v1.md), and [threading mode](runtime-threading-mode-v1.md). No existing syntax is removed.

## Source syntax

The owner requests the following two equivalent header/body forms (independent programs):

```atto
fnc foo() -> int
    throws, suspends
begin
    return 42;
end
```

```atto
fnc foo() -> int
    throws, suspends
as
    return 42;
end
```

Both are ordinary statement bodies with explicit return. Preserve existing prefix suspension markers and aliases, typed failure clauses, effects/budget maps, result placement and body families. The new comma-separated list is a contextual header extension, not a new global keyword family. Recognize as as a body opener only after a complete admitted header in this profile; do not change casts, aliases or expression bodies. Preserve the author's body delimiter by default.

Bare throws is an explicit broad ordinary-throw upper bound, never an error handler or a replacement for typed throws E1, E2. Proposed lowering is the existing admissible ordinary-throw root capability; if that cannot be represented soundly, reject before artifact emission pending owner review. Do not erase typed failure sets. Distinguish commas separating nominal error types from commas introducing known contextual effects using structural parsing and resolved type names; ambiguous headers reject, not guess. Duplicate semantic effects across prefix, list and map reject; contradictory bounds reject. Existing alias identity and formatter rules apply. No implicit task creation, await, OS blocking, locking or permission grant.

## Candidate effect inventory

Reuse existing semantic identities first: throws, raises, panics, suspends, spawns, purity, critical admission and structured allocation/budget constraints. Investigate additional contextual spellings blocking, allocates, locks, sends, receives, nondeterministic, unsafe; these names are NOT ratified keywords. Separate may-suspend from may-block-carrier; allocation budgets and typed errors retain precision. Effects are transitive upper bounds, not authority. Resolve latent future/task effects at execution boundaries; unknown foreign or indirect summaries fail closed in strict contexts. No effect-only overloads or ABI changes are introduced.

## Flow-sensitive concurrency obligations

1. Reject explicit suspension or potentially blocking operations while ordinary exclusive locks or no-yield critical loans remain live. A function declaring both effects is legal when the live regions do not overlap. Use typed CFG including exceptional exits, cleanup, callbacks, loops and cancellation.
2. Enforce existing ownership and projected borrow rules across suspension; permit only independently proven safe pinned/noninterfering loans. No new lock syntax is specified.
3. Check ordered lock capabilities and statically known mandatory wait dependencies. Reject proven cycles; distinguish possible cycles and dynamic waits. Runtime wait tracking must account for alternatives, external progress, mailbox capacity, joins and resource multiplicity; do not equate every graph cycle with deadlock.
4. Separate carrier-blocking operations from scheduler suspension; prohibit worker-pool self-dependency and blocking under no-yield guards. Explicit offload needs bounded admission and cancellation contracts.
5. Concurrent-default actors and supervisors retain ownership isolation. Parallel handlers may access disjoint owned state or explicitly synchronized state; child lifecycle transitions must be linearizable. No implicit reentrancy or ambient mutable supervisor aliases.
6. Structured task ownership, cancellation cleanup and physical drain before reclamation apply in both single-threaded and multithreaded modes. Cancellation request is not termination. Single-thread mode does not prove deadlock freedom.
7. Preserve fairness assumptions, bounded mailbox backpressure, generation fencing and explicit failure diagnostics. No universal liveness guarantee for arbitrary code or external I/O.

## Verification plan

Typed CFG/MIR must retain effect rows, live guards, ownership, mandatory wait edges, cancellation and resource identity through AOT lowering. SMT: guard/suspension incompatibility, acyclic ranked lock acquisition, no early reclamation; include weakened-rule SAT controls. Model-check supervisor transitions, bounded mailbox admission, task joins and cancellation under stated fairness assumptions. Prove progress only within a defined model; bounded checks are not universal proofs.

## Target conformance cases (all NOT_EXECUTED)

- Both owner header examples return 42; equivalent prefix suspension spelling preserves effect identity.
- Existing typed throws lists and effects/budget maps retain semantics; nested generic types and comments parse structurally.
- Reject duplicate suspension aliases, malformed lists, unknown effects, conflicting bounds, missing end and nonvoid fallthrough.
- Reject undeclared direct/transitive suspension, including explicit await of an immediately-ready operand; retain existing lexical admission rules.
- Reject live ordinary guard across suspension or blocking; accept release-before-suspend; reject exceptional-path guard leaks and unsafe callback summaries.
- Reject statically proven mandatory lock/request/join cycles; accept acyclic waits and nonwaiting cyclic messaging; test dynamic alternatives without false deadlock claims.
- Exercise bounded mailbox saturation, worker exhaustion, cancellation before/after grant, cleanup and physical retirement, parallel supervisor transitions and disjoint actor-state access.
- Run positive and negative guest cases on one worker and multiple workers across Java, Rust, LLVM, .NET, Cranelift, Wasm, JS, Forge and Wasmtime where supported. Unsupported targets reject without artifact. Record exact head, toolchain, fixture, executed steps and diagnostic/output; parser-only and zero-step runs are not guest evidence.

No compiler/runtime implementation, executed proof or parity claim is made by this draft. Follow-up: reconcile bare failure bound and contextual as with grammar owners, then add machine-readable conformance and compiler implementations.
