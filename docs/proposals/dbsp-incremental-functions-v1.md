# Require executable incremental function and Z-set conformance

Add real compiled guest fixtures: canonical revenue lambda, empty input, duplicates, insert/delete/update, zero consolidation, signed weight and overflow, map/filter/group/sum, simultaneous two-sided join deltas, recursive convergence and unsupported recursion. Compare every committed epoch against independent full evaluation oracle; randomized sequences and negative controls dropping cross term, retractions and dependencies. Verify independent instances, dynamic branch/absence dependencies, unchanged reuse counters, cancellation/failure atomicity, snapshot version validation, bounded live allocation and actor teardown, checkpoint/replay, duplicate and reordered delivery, backfill/live cutover. Reject untracked effects and unsupported modifiers. Test Java/Rust/LLVM/.NET/Cranelift/JS/Forge and applicable Wasmtime guests in single/multithread modes. Require exact head/tree, commands, nonzero executed steps, outputs and memory receipts; no parser-only or model-only parity. Status NOT_EXECUTED until evidence.

## Shared constraints
AI attribution: OpenAI GPT-6.2 Sol (Instant).
Coordinate with https://github.com/atto-lang/atto-spec/issues/1063 and https://github.com/atto-lang/atto-platform-conformance/issues/2385. DBSP-inspired algebraic updates complement dependency-based selective recomputation. Full AOT, zero tracing GC, actor isolation, bounded retained state, deterministic ownership-based reclamation, single-thread guest and multithread parity. No implicit global cache. This is a design-only proposal, not implemented or qualified.
Canonical syntax:
```atto
incremental fnc revenue(orders: ZSet<Order>) -> decimal {
    return orders.sum(|o| -> o.price);
}
```

## Concrete vectors (integration of #2388)
| ID | Operation | Expected |
|---|---|---|
| INC-001 | Empty weighted collection | sum 0 |
| INC-002 | Add (a,10) weight 2 | sum 20 |
| INC-003 | Retract one (a,10) | sum 10 |
| INC-004 | Replace remaining (a,10) with (a,15) | sum 15 |
| INC-005 | Join weights 2 and 3 | weight 6 |
| INC-006 | Retract one left occurrence | weight 3 |
| INC-007 | Observe absent key then insert it | invalidate observer |
| INC-008 | Edges a→b→c; delete b→c | a→c unreachable |
| INC-009 | Fork sum 15; add 7 to child | parent 15, child 22 |
| INC-010 | Abort before publication | prior version visible |
| INC-011 | Crash after durable publication | new version recovered |
| INC-012 | Stale writer epoch | reject without mutation |
| INC-013 | Cancel with immutable borrow | no dangling reference; eventual retirement |
| INC-014 | Mutate shared copy! view | reject |
| INC-015 | Untracked clock read | reject or explicit effect boundary |
| INC-016 | Join old weights 2,3; deltas 1,2 | new 15, delta 9; cross term 2 |
Compare every committed result to independent full evaluation. Assert reuse via counters, not timing alone. These are design vectors, NOT_EXECUTED; convert to native positive/negative .atto fixtures after grammar alignment. AI: OpenAI ChatGPT.

## Scalar weight boundary qualification
Candidate source: atto-lang/atto-common-source commit 31ddcfde75f309ed41054f7e322c8e4aad6a36f1, stdlib/std/zset_weights.atto. Test checked_add and checked_retract on Cartesian product of MIN, MIN+1, -100, -1, 0, 1, 100, MAX-1, MAX; negate each value. Compare with arbitrary-precision integer oracle, returning None outside signed i64 range. Include zero-presence and negative-presence checks. Host BigInt model passed 171 arithmetic comparisons; this is NOT_EXECUTED for actual Atto guests. Register and pin the unit, compile native positive/negative fixtures and record exact-head AOT evidence before claiming support. AI: OpenAI GPT-6.2 Sol.

## Checked join weight multiplication
Source candidate atto-lang/atto-common-source@2eadaa42d5557f127f13f03ede96d59d3f4dac0e. Test all pairs from MIN, MIN+1, -3037000500, -3037000499, -100, -2, -1, 0, 1, 2, 100, 3037000499, 3037000500, MAX-1, MAX. Independent arbitrary precision host model passed 225 comparisons, assuming signed division truncates toward zero. Require guest verification of division semantics, MIN * -1 rejection, zero products, negative weights, and atomic rejection of overflowing join epochs. Guest status NOT_EXECUTED. AI: OpenAI GPT-6.2 Sol.
