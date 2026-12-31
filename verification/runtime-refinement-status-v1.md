# Runtime refinement status v1 (candidate)

**Status: evidence map, not a proof. This document records which real runtime components have a
formal model, which model is checked, and what remains unrefined. Wording follows the historical
verification receipts; nothing here is a current CI claim.**

A runtime component is *refined* when an implementation in a shipped compiler/runtime satisfies a
named formal model under declared bounds. Refinement claims are per component, per backend, per
head. A model pass is never an all-backend proof, and a host test is never a refinement.

## Components and models

| Component | Formal model | Model status | Implementation refinement |
| --- | --- | --- | --- |
| Actor scheduler / mailbox | `formal/actor_trace_refinement_v2.md`, `contracts/actor-trace-v2.json` (common-source), verifier `bin/check_actor_trace_v2.py` (platform-conformance) | Bounded trace model with linearization points; finite checked traces exist | Real staged mailbox runners (`verification/actor-staged-*.mjs`) and per-backend stop-race executions recorded in [implementation coverage](../proposals/verified-core-implementation-coverage.md). Java/LLVM/.NET receipt-check and stop-race counts are historical evidence, not current claims. |
| Allocator / arena | `formal/zero-gc-arena-slot-v1.smt2`, `context-arena-aot-v1*`, `arena-loan-*` models | SMT-checked slot/loan properties within declared widths | Real actor-arena reservation and retirement code exists in the runtime and pool registries; a full allocator refinement (bounded admission, exact retirement, no hidden allocation on strict paths) is not yet closed. `spec/memory-pooling-v1.md` records the known dynamic-allocation caveat in `ActorResourceRegistry`. |
| Continuations / suspension | `formal/continuation-reservation-inductive-v1.smt2`, conditional-return and cleanup-order models | SMT-checked reservation and cleanup-order properties | Real suspension frames and exactly-once release on return/cancellation paths are specified in `spec/24-aot-zero-gc-controlled-dynamism.md` and `spec/06-async-and-scheduling.md`; per-backend executable refinement evidence is open. |
| Staged MIR / lowering | `verification/staged-mir/` (C model + verifier) | Reference model for staged lowering | Backend lowering checks exist per compiler lane; see the parity-testing repo lanes. |

## Rules

1. A refinement claim binds: component, model file and digest, implementation source identity
   (repo/commit), backend and target, and the executed-evidence receipt.
2. Nondeterminism is admitted only within the model's declared bounds (interleavings, budgets,
   trace depth). Claims outside a bound are NOT_EXECUTED, not failures.
3. A new runtime component (for example a replacement scheduler or allocator) starts unrefined
   and must name its model before claiming any guarantee.
4. Refuting witnesses count: a single concrete counterexample trace invalidates the claim until
   the model or the implementation is amended.

## Open work

- Allocator refinement closure (bounded admission and exact retirement across backends).
- Continuation refinement on real suspended-execution fixtures.
- Elevating the historical per-backend execution counts to re-run receipts at current heads.