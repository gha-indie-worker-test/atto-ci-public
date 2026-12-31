# Reviewing semantic claims and evidence

Companion to atto-lang/atto-spec#903 and #904. This document proposes review criteria only. All guest results for this document remain NOT_EXECUTED.

## Keep the claims separate

| Claim | What a reviewer would need | Insufficient on its own |
| --- | --- | --- |
| Exhaustive match | Every inhabited case covered by unguarded arms under [chapter 02](../spec/02-types-and-patterns.md) | A guard that always returns true |
| Sound constructor refinement | Equations scoped to each arm, with hidden types prevented from escaping | Correct dispatch over ordinary enums |
| Safe local storage | A lifetime covering every reachable use and cleanup | A fixed binding or a single owner |
| Guest zero tracing-GC | Governed reclamation for guest-owned allocations without guest tracing | A quiet collector during one run |
| Allocation-free operation | A defined accounting boundary including transitive calls, failures and cleanup | Guest zero tracing-GC |
| Process zero-GC | Coverage of host runtime, dependencies and foreign calls | Guest arena measurements |
| Sealed guest AOT | All reachable guest code compiled before execution without interpreter or JIT fallback | A native host binary |
| Bounded recursive stack | Bound covering each edge on the declared cycle | One successful deep call |
| One-shot continuation | At most one entry and exactly one disposition of captures, including cancellation | A single successful resume |

[Chapter 24](../spec/24-aot-zero-gc-controlled-dynamism.md) distinguishes AOT and reclamation profiles. A guest can allocate owned buffers and reclaim them deterministically. Allocation volume, peak live memory and release latency remain independent questions.

## Classify one claim at a time

Record the feature, specification revision, edition, backend, compiler revision, architecture, profile and threading mode. Identify the expected outcome before comparing results. Attach the fixture revision, toolchain, command, diagnostic or output, artifact identity where relevant and evidence of actual executed steps. For negative cases distinguish the expected rejection from a crash, unrelated parse error or missing toolchain.

| Status | Use when |
| --- | --- |
| VERIFIED | Execution establishes the stated claim for that exact scope. |
| FAILED | A qualifying run contradicts the expected outcome. Keep its counterexample visible. |
| PARTIAL | Only a named subset is supported. Split out the remaining cases and retain their individual statuses. |
| NOT_EXECUTED | No qualifying execution is available, including zero-step CI or host-only results for a guest claim. |
| UNSUPPORTED | The chosen profile deliberately excludes the capability. Cite its exclusion. |
| NOT_IMPLEMENTED | The capability is required and its absence has been established independently of missing runs. |

For example, if the ordinary enum case runs but an indexed constructor has no agreed syntax, report the first outcome separately and keep the second as an open design question. A pending design decision is outside the execution matrix until its contract is defined.

## Proof scope

Record assumptions, bounds, a positive case and a counterexample that would expose a weakened rule. A model of token retirement may establish exclusivity under its assumptions. Connecting that result to a particular compiler requires evidence that lowering and runtime transitions preserve the model.
