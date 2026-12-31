# Proposed portable closed-call rank certificate v1

This is an opt-in, closed, nonrecursive scalar admission reference, not a normative change to AttoLang recursion, actors, or tail calls. A compiler adapter must extract its complete typed direct-call inventory from the admitted source/IR, including syntactically unreachable functions, branches and repeated edges. Function IDs are resolved to unique integer indices; unresolved/dynamic targets are outside this profile. Each function activation counts as one, so a leaf has rank 1. A positive profile-supplied limit applies to all functions. Duplicate edges affect work, not depth.

For each function v, the exact certificate is H(v)=1+max({H(w): v calls w} union {0}). Check all ranks are positive integers at most L and the exact recurrence for every function; reject cycles, missing targets and over-limit graphs. This is NOT machine stack bytes, transitive evaluation work, scheduler reductions, actor population or physical memory. Tail-transfer and bounded-recursion profiles have different semantics.

## Mathematical argument

For any finite DAG, induct on reverse topological order: each leaf has one activation; every nonleaf path starts at v and continues through a child, so its longest length is 1+the largest child height. This recurrence gives the unique exact rank independent of traversal or memoization order. Conversely every edge in an accepted certificate strictly decreases rank, so a directed cycle is impossible (summing positive decreases around a cycle gives a contradiction). With a prefix p of active ancestors, p+H(v) <= L is necessary and sufficient for every syntactic path from v to fit; an implementation must not bypass this check on cache hits. Physical feasibility and actual compiler extraction/refinement require separate evidence.

## Related candidates and evidence boundaries

- Java [#2719](https://github.com/atto-lang/atto-source.java/pull/2719): checked-i32 full-module syntactic call admission, depth 32; exact hosted Java qualification exists, not yet evidence of this adapter.
- Rust [#910](https://github.com/atto-lang/atto-source.rs/pull/910): typed rank certificate candidate; [#601](https://github.com/atto-lang/atto-source.rs/pull/601) actor-specific depth 64 is a different profile.
- LLVM [#380](https://github.com/atto-lang/atto-source.llvm/pull/380): expanded checked-i64 work; must not equate work budget with rank.
- Forge [#481](https://github.com/atto-lang/atto-source.forge/pull/481): host native-stack envelope in bytes; distinct property.
- [Conformance #840](https://github.com/atto-lang/atto-platform-conformance/pull/840): tail-transfer model, explicitly outside this nonrecursive certificate.

Every compiler adapter (Java, LLVM, .NET, Forge, Rust, Wasm, Cranelift, JS, HDL, Atto, realtime) is NOT_EXECUTED for this portable profile. Do not interpret host reference checks as backend parity. An adapter receipt must identify the compiler SHA/tree, extracted graph, rank limit, verified certificate/denial, exact executable test inventory, and real guest outcomes where relevant.

## Reproduction

`node tests/closed-call-rank-v1-reference.mjs` executes an independent path-enumeration oracle against reverse-worklist ranks for every directed four-node graph, including self-loops and cyclic graphs, plus a 100000-node chain, duplicate-edge and invalid-index controls. `z3 -smt2 formal/ClosedCallRankV1.smt2` checks local arithmetic induction obligations. These obligations and the mathematical argument concern the abstract model, not implementation refinement.

## Untrusted certificate boundary

The reference rejects empty or sparse graph/rank arrays, missing and out-of-range targets, non-integer ranks and limits, and malformed graph elements before evaluating recurrence. Reference resource caps (100,000 functions, 1,000,000 edges) bound its own allocation; these are reference implementation limits, not language limits. Independently enumerate all 512 directed three-node graphs and all 27 candidate rank vectors at limit 3, checking verifier acceptance against the path oracle. Neither a producer-generated witness nor an editable receipt is trusted without validation. This is abstract witness validation; compiler extraction remains a separate obligation.
