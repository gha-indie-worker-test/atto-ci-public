# Implicit-parallel AOT admission and progress model v1

**Status: PROPOSED. Source-free reference admission checker, execution-plan manifest and bounded progress explorer are implemented; compiled AttoLang guest execution, device execution and backend integration remain NOT_EXECUTED.**

## Design goal

[RFC: Bend-inspired implicit data parallelism](../research/bend-inspired-implicit-parallel-v1.md) §6 and §7 state two acceptance obligations that a registry of source targets cannot check by itself:

1. every `par do`, `par reduce`, `par map` and `par on gpu` region is fully resolved, bounded and lowered **before** an artifact is emitted, and
2. the admitted plan provably has no deadlock, data race or starvation under the declared worker pool.

This proposal supplies a host-only oracle for the *shape* of those obligations. It consumes a canonical set of facts a frontend/compiler must derive from typed HIR, rejects inadmissible fact sets with the same stable diagnostics as the conformance registry, emits the manifest an AOT artifact must carry, and explores scheduling choices over the admitted plan.

The accompanying JavaScript model in [scripts/implicit-parallel-aot-safety-v1.mjs](../scripts/implicit-parallel-aot-safety-v1.mjs) is **not** a parser, type checker, effect/ownership checker, lowering pass, scheduler, AOT artifact or guest execution receipt. It cannot decide whether a real compiler derived the input facts correctly. It can only prove that a fact set is internally consistent and that the resulting plan shape is safe under the stated bounds.

## Plan facts

A plan is canonical JSON with schema `atto.implicit-parallel.plan.v1`. Non-canonical JSON, a foreign schema, non-object input or a non-slug identity is rejected before any rule runs.

| Fact | Meaning | Source obligation |
| --- | --- | --- |
| `effects` | observable effects in the region; must be empty | typed effect facts |
| `captures[]` | `{name, mutable}`; any `mutable: true` rejects | ownership/borrow facts |
| `branches[]` | `{index, reads[], writes[], waits[]}` | parallel-region IR |
| `writeProof` | `disjoint` only when the compiler proved pairwise-disjoint writes | alias/disjointness proof |
| `operator` | `{op, associative, identity}` | law/identity evidence |
| `numeric` | `{element, mode, tolerance?}` | numeric policy §5.4 |
| `depth`/`maxDepth`, `fanOut`/`maxFanOut` | admitted bounds | compile-time bound derivation |
| `workers`/`poolCeiling` | requested carriers and fixed pool ceiling | tenant/actor configuration |
| `queueCapacity` | finite task-queue bound | static execution plan |
| `join` | `helping` only; `parking` rejects | join policy |
| `placement`/`device` | CPU/GPU requirement and device evidence | explicit GPU kernel contract |
| `aot` | region count, precompiled kernels, manifest completeness, codegen flags | AOT contract §6 |
| `workload` | host-model values used by the oracle only | **model input, not source** |

`workload` exists so the oracle can show that a fixed reduction tree yields identical results and failures at different worker counts. It is not part of the proposed source language or wire format.

## Admission rules

Rules run in a fixed order and the first violation yields the diagnostic. Registry codes (`E_PAR_*`, `E_GPU_*`, `E_AOT_*`) are the same strings pinned by [atto-platform-conformance contracts/bend-implicit-parallel-v1.json](https://github.com/atto-lang/atto-platform-conformance/blob/main/contracts/bend-implicit-parallel-v1.json). Codes prefixed `MODEL_` are local to this oracle and are not conformance targets.

1. `E_AOT_RUNTIME_CODEGEN` — runtime source compiler/JIT/NVRTC/dynamic kernel load.
2. `E_PAR_PARTIAL_PUBLISH` — a branch publishes before the region join.
3. `E_GPU_LOCK_WAIT`, `E_GPU_TENANT_MISMATCH`, `E_GPU_CLOSURE`, `E_GPU_ALLOC_UNBOUNDED`, `E_PAR_DEVICE_ESCAPE` — device hazards.
4. `MODEL_STALE_DEVICE_GENERATION` — stale generation would be admitted (model-only).
5. `E_GPU_UNAVAILABLE` — `on gpu` required but no admitted provider; never a CPU fallback.
6. `E_PAR_MUTABLE_CAPTURE`, `E_PAR_EFFECT` — impurity and shared mutable capture.
7. `E_PAR_WAIT_CYCLE`, then `E_PAR_BLOCKING_WAIT` — a branch may not wait at all.
8. `E_PAR_BLOCKING_JOIN` — a parking join is rejected before a runtime can reach it.
9. `E_PAR_ALIAS_WRITE` — overlapping writes without a disjointness proof.
10. `E_PAR_DEPTH_BUDGET`, `E_PAR_FANOUT_BUDGET`, `MODEL_QUEUE_BOUND` — unbounded depth, fan-out or queue.
11. `E_PAR_FLOAT_REASSOC`, `MODEL_FLOAT_TOLERANCE`, `E_PAR_NON_ASSOCIATIVE` — numeric law violations.
12. `MODEL_OPERATOR_IDENTITY`, `MODEL_WORKER_CEILING`, `MODEL_AOT_PLAN_INCOMPLETE` — missing identity, oversubscription or an incomplete manifest.

A rejected plan returns `{ok: false, code, detail}` and **no manifest**. The model never emits a "best effort" plan.

## Static execution manifest

An admitted plan yields schema `atto.implicit-parallel.manifest.v1`:

- region identity, admitted depth/fan-out/queue/worker bounds;
- join policy and numeric mode;
- placement requirement and one precompiled kernel entry per region for `on gpu`;
- `runtimeCodegen: false` as a recorded fact, not a promise;
- a SHA-256 digest over the canonical manifest.

The digest is stable for the same facts and changes when a bound changes, so an artifact can be audited without trusting a runtime decision. A runtime that cannot honour a manifest entry must fail closed.

## Fixed reduction tree

The reduction tree shape is chosen at admission and is part of the plan, never a runtime decision. `balanced` and `left` shapes are both available; `ordered` float mode and `sequential` override use the left spine so the grouping is the documented sequential fold. Worker count therefore changes *who runs a node and when*, not the arithmetic.

Consequences exercised by the tests:

- a checked-integer reduction returns the same value at 1/2/8/64 workers;
- a checked overflow returns the same typed failure at the same tree node for every worker count;
- ordered float `0.1 + 0.2 + 0.3` is `0.6000000000000001` bitwise;
- unordered float stays inside a declared tolerance and is explicitly **not** reported as ordered parity;
- failure identity is the lowest failing branch index, independent of completion order;
- a map preserves source order;
- the sequential override produces the same value.

## Progress model

`explore` performs bounded exhaustive exploration of the admitted fork/join DAG (≤12 nodes, ≤200 000 states) with adversarial dispatch and completion order.

- A **helping** joiner keeps its carrier slot available and consumes ready work, so ready units cannot be stranded.
- A **parking** joiner consumes a slot and does nothing. With a single carrier this reaches a state with ready work and no slot able to run it, which the model reports as `deadlock: true` with the action trace. This demonstrates the RFC §7.1 non-blocking-join rule and the §8 "replace helping join with a parking join" mutation.
- Admission still rejects `join: 'parking'` at compile time; the scheduler mutant is a model control for showing *why*, not a way to run a rejected source plan.
- `drain` models a bounded FIFO with backpressure: 100 units at capacity 4 admit and complete 100 units with zero drops and no starvation.

The model does **not** prove fairness for an arbitrary continuous arrival stream, real carrier preemption, device completion or nested-region scheduling. Those remain backend gates.

## Mutation matrix

`mutationExpectations()` pins 23 mutations, each of which must be rejected with the expected code or, for the parking-join scheduler mutant, must deadlock. They include:

| Mutation | Expected |
| --- | --- |
| remove associativity | `E_PAR_NON_ASSOCIATIVE` |
| remove identity | `MODEL_OPERATOR_IDENTITY` |
| mutable capture | `E_PAR_MUTABLE_CAPTURE` |
| overlapping writes | `E_PAR_ALIAS_WRITE` |
| blocking wait | `E_PAR_BLOCKING_WAIT` |
| wait cycle | `E_PAR_WAIT_CYCLE` |
| parking join | `E_PAR_BLOCKING_JOIN` |
| unbounded fan-out | `E_PAR_FANOUT_BUDGET` |
| depth overflow | `E_PAR_DEPTH_BUDGET` |
| runtime codegen | `E_AOT_RUNTIME_CODEGEN` |
| partial publish | `E_PAR_PARTIAL_PUBLISH` |
| cross-tenant | `E_GPU_TENANT_MISMATCH` |
| implicit CPU fallback | `E_GPU_UNAVAILABLE` |
| device escape | `E_PAR_DEVICE_ESCAPE` |
| device wait under lock | `E_GPU_LOCK_WAIT` |
| GPU closure | `E_GPU_CLOSURE` |
| unbounded device allocation | `E_GPU_ALLOC_UNBOUNDED` |
| actor effect | `E_PAR_EFFECT` |
| float reassociation | `E_PAR_FLOAT_REASSOC` |
| unbounded queue | `MODEL_QUEUE_BOUND` |
| worker oversubscription | `MODEL_WORKER_CEILING` |
| incomplete manifest | `MODEL_AOT_PLAN_INCOMPLETE` |
| stale device generation | `MODEL_STALE_DEVICE_GENERATION` |

## Evidence boundary

Every result carries `evidence: "REFERENCE_MODEL_ONLY_NOT_GUEST_EXECUTION"`. The model does not:

- parse, type-check, borrow-check or effect-check `.atto` source;
- prove that a compiler derived the input facts;
- lower to MIR/SIMD/GPU or emit an artifact;
- run a scheduler, allocate a carrier, fence a device or observe a physical queue;
- satisfy P1, P1S, P2, P3, P4, P5 or P6.

The `IPV1-*` names in the tests are host analogues of conformance targets, not executed conformance results. All backend execution fields remain `NOT_EXECUTED`.

## Run

```sh
node --test tests/implicit-parallel-aot-safety-v1.test.mjs
```

## Relationship to concurrent proposals

This model owns one slice: deterministic admission diagnostics, the static manifest shape and bounded progress evidence for explicitly written `par` regions. It does not own proof obligations or backend execution.

- [Bend-inspired implicit-parallel RFC](../research/bend-inspired-implicit-parallel-v1.md) — normative source surface, numeric policy and acceptance gates P0–P6.
- [Explicit concurrency, ownership and progress v1](../language/explicit-concurrency-progress-v1.md) — owner-directed target that forbids automatic parallelization of arbitrary guest expressions and hidden waits. Any implicit-parallel surface must stay an explicit, compiler-checked `par` region with no hidden await; this model adds no scheduler-side suspension.
- [Pia x Par verified parallel protocol proposal](https://github.com/atto-lang/atto-spec/pull/756) and [Pia-inspired CUDA/GPU safety proposal](https://github.com/atto-lang/atto-spec/pull/757) — proof-obligation and device-protocol layer. They supply obligations the frontend must discharge; this model's plan facts (`writeProof`, `operator.associative`, bounds, manifest) are one landing zone for those results. Neither supersedes the other; no second IR or ABI is introduced here.
- [Conformance registry #1855](https://github.com/atto-lang/atto-platform-conformance/pull/1855) (merged) — pinned target sources and oracle. Pia/Par registry drafts [#2023](https://github.com/atto-lang/atto-platform-conformance/pull/2023) and [#2025](https://github.com/atto-lang/atto-platform-conformance/pull/2025) extend the target corpus; this model's diagnostic codes are checked against the merged registry only.
- [atto-common-source #461](https://github.com/atto-lang/atto-common-source/pull/461) / [issue #460](https://github.com/atto-lang/atto-common-source/issues/460) — portable structured parallel algorithm proposal, proposal-only. The first CPU `par reduce` slice is expected there or in a backend, not here.
- [atto-source.llvm #2322](https://github.com/atto-lang/atto-source.llvm/pull/2322) (checked SAXPY source and offline SPIR64) and [#753](https://github.com/atto-lang/atto-source.llvm/pull/753) (OpenCL provider) — existing explicit GPU contract. `par on gpu` lowering must reuse them; this model does not define a device ABI.
- Umbrella tracking: [issue #708](https://github.com/atto-lang/atto-spec/issues/708) (research parity) and [issue #856](https://github.com/atto-lang/atto-spec/issues/856) (systems programming capabilities, where issue #460 sits).

Decision boundary: #676/#761 define admission facts and manifest; #756/#757 define proof obligations; #2023/#2025 define targets; backends execute. No proposal in this set may claim another's evidence.

## Integration plan

- **atto-spec:** this proposal, the source-free oracle and its host tests.
- **atto-platform-conformance:** keep the registry as the target source of truth; add the model diagnostic codes as admission expectations only when a backend can actually emit them.
- **atto-common-source / atto-source.\*:** derive plan facts from real typed HIR and emit the manifest from a real AOT build.
- **atto-test.cli:** run the mutation matrix as a compile-rejection suite once a frontend exists.

The first executable milestone remains a CPU `par reduce` over `int` with checked add at 1/2/8/64 workers and deterministic result/failure, followed by scheduler and lock-order tests, and only then GPU lowering through the existing explicit launch contract.
