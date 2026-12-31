# Pia × Par: proof-carrying parallel regions and session-typed device protocols v1

**Status: RESEARCH / PROPOSED (2026-12-13).** Design direction requested by the repository owner. This is not ratified grammar, compiler lowering, verifier support, runtime behavior or device evidence. Every executable obligation in this document is **NOT_EXECUTED**. Candidate spellings are pinned only so the companion conformance registry can name the same shapes consistently.

This RFC combines two inspirations and one constraint:

- **[Pia](https://pia-lang.dev/)** shows that admission and safety conditions can be *proof obligations discharged before code generation*, with interval analysis and SMT, counterexamples on failure, erasure of proved checks, and certificates that name what was proved.
- **[Par](https://par.run/)** shows that concurrency can be *communication*, that communication can be a linear type, and that a tree-shaped topology rules out whole classes of deadlock by construction.
- **AttoLang's existing contracts** already provide actors, checked ownership and borrowing, typed effects, contracts (`requires`/`ensures`/`invariant`), protocol typestate, AOT totality and GPU evidence gates. The proposal is to connect those contracts, not to add a second runtime or a second semantics.

Companion registry: [atto-platform-conformance #2023](https://github.com/atto-lang/atto-platform-conformance/pull/2023) (the canonical heterogeneous Pia/Par conformance draft; it now also carries the 16 pinned source candidates, the host-only integrity/reference-model test and the checked-reduction SMT obligations previously filed separately). That registry does not execute a compiler, a verifier, a solver, a certificate check or a GPU.

### Companion drafts and scope split

This RFC is the umbrella direction. Detailed surfaces are reviewed in their own drafts, not duplicated here:

- [Pia-inspired proof-guided parallel regions and CUDA/GPU safety](https://github.com/atto-lang/atto-spec/pull/757) — Pia-side proposal for footprint proofs, collectives, CUDA memory scopes, DMA retirement and quotas.
- [Par-inspired linear session types and safe actor/task protocols](https://github.com/atto-lang/atto-spec/pull/758) — Par-side proposal for dual endpoints, typed transitions, linear settlement, credits and conditional progress.
- [Conformance #2023](https://github.com/atto-lang/atto-platform-conformance/pull/2023) — the 40-target heterogeneous registry, formal obligations and pinned source fixtures for the two proposals above and this RFC.
- [Model #761](https://github.com/atto-lang/atto-spec/pull/761) — host-only AOT admission, manifest and progress oracle for the earlier [Bend-direction RFC](bend-inspired-implicit-parallel-v1.md) (#676 / conformance #1855).

## 1. Motivation

AttoLang already has a direction for implicit parallelism and GPU placement ([Bend-inspired implicit parallel v1](bend-inspired-implicit-parallel-v1.md)) and a direction for session-typed actor protocols ([Par-inspired verified actor sessions](par-inspired-direction-v1.md)). What neither document yet supplies is the layer that makes the two trustworthy together:

1. **Admission is a policy list, not a proof.** The Bend direction says "reject mutable captures, overlapping writes, unbounded fan-out, non-associative operators". A list of rejections tells a backend what to check, but not how to decide it, what evidence it produced, or how a build can be audited later. Pia's answer is to turn each condition into a named goal with a discharging method, a counterexample on failure and a checkable receipt on success.
2. **The device boundary is untyped.** A kernel launch is a message. Today the GPU contract describes admission, leases and fences procedurally. There is no protocol type that a *session* can be checked against, so "submit, then fence, then publish" is an invariant of the runtime rather than a type the author and the compiler both see.
3. **Parallelism and messaging are studied separately.** For a GPU-bound program these are the same concern: a host carrier submits work, a device cohort completes or fails, and a receipt correlates the completion with the submission. That is a session, a linear resource and a correlated reply — Par's subject matter — wrapped in obligations that must be proved, Pia's subject matter.

The transferable lessons are:

- From Pia: **make admissibility a proof obligation with a counterexample and a receipt, and erase the check only when the proof succeeds.**
- From Par: **make the device boundary a linear, typed protocol whose topology is a tree, so ownership conservation and deadlock freedom are structural rather than hoped for.**

This RFC proposes those two additions over the existing Bend-direction surface. It does not propose a new execution model, a new actor semantics, a JIT, runtime kernel compilation, or an imported Pia or Par implementation.

## 2. What to adopt, adapt and reject

| Source idea | AttoLang disposition |
| --- | --- |
| Pia: every safety condition is a compile-time goal | **Adopt as a target.** Parallel/device admission becomes named obligations O1–O9 (§4.1). |
| Pia: intervals first, then Presburger, then SMT | **Adopt as a target.** Ordered discharge tiers with recorded method per goal (§4.2). |
| Pia: counterexample on failure | **Adopt.** A failed obligation reports an input witness, not just a diagnostic code (§4.3). |
| Pia: proved checks are erased from machine code | **Adopt with a guard.** Erasure requires a proved obligation and the AOT manifest entry; an unproved or skipped goal keeps the check or rejects (§4.4). |
| Pia: proof certificates, versions, advisories | **Adapt.** Reuse Atto's contract/proof-receipt language; bind obligations to artifact and dependency hashes (§4.5). |
| Pia: repr / explicit allocators, no GC | **Already aligned.** Atto's ownership, arena and zero-GC contracts remain authoritative; this RFC adds no allocator. |
| Pia: `spread`, collectives, shared loop invariants | **Adapt selectively.** Only where the existing `par` surface can express the same admitted region; no second parallel dialect. |
| Par: every value is a channel; protocols are types | **Adopt at the device and actor boundary.** A device lease is a session endpoint with a protocol (§5). |
| Par: tree-shaped communication rules out deadlock | **Adopt as a structural admission condition.** Region and session topologies must be trees or proved acyclic (§5.3). |
| Par: automatic concurrency from data dependencies | **Adapt.** Intra-turn `par` eligibility is derived from proved purity and disjointness, never from a runtime guess. |
| Par: one foundation, many styles via sugar | **Reject as a requirement.** Atto keeps its existing syntax and adds protocol clauses, not a process-calculus surface. |
| Par: linear logic as the *only* type foundation | **Reject.** Ownership, borrowing, effects and contracts stay authoritative; linearity is used where a resource must not be copied. |
| Pia/Par: dynamic or runtime-specialized execution | **Reject.** AOT totality and the no-runtime-codegen rule are unchanged (§6.5). |

## 3. Relationship to existing AttoLang contracts

This is additive work; it supersedes no existing contract.

- [Bend-inspired implicit parallel v1](bend-inspired-implicit-parallel-v1.md) defines the candidate `par` surface, the admissibility list, the AOT parallel-region manifest and gates P0–P6. This RFC **consumes** that surface and defines how its admission conditions are proved, recorded and audited. It does not rename or replace `par do`, `par map`, `par reduce` or `par on gpu`.
- [Par-inspired verified actor sessions](par-inspired-direction-v1.md) defines `define protocol`, protocol states, binary duality and the endpoint-conservation models. This RFC reuses that syntax and those models for the host↔device boundary; it adds no third protocol language.
- [GPU actor batching, placement and migration](../architecture/gpu-actor-batching-placement-v1.md) and [GPU actor backend acceptance](../architecture/gpu-actor-backend-acceptance-v1.md) define F0/F1/R0/R1/R2/G0/G1 evidence gates. Every device claim in this RFC is still subject to those gates; a host model, emulator or fake provider cannot satisfy them.
- [GPU kernels v1](https://github.com/atto-lang/atto-platform-conformance/blob/main/docs/ATTO_GPU_KERNELS_V1.md) defines explicit `compute fnc`, `launch`, `DeviceRead`/`DeviceWrite`, launch geometry and provider trust. The session in §5 lowers to that contract; it must not invent a second launch ABI.
- [Design-by-contract assertions v1](../language/design-by-contract-v1.md) defines `requires`, `ensures` and `invariant`. This RFC uses those clauses as the author-visible way to discharge generated obligations; it proposes one additional candidate clause, `decreases` (§4.1, O7).
- [Contract refinement v1](../language/contract-refinement-v1.md) defines the P/Q/E/R/B relation and proof receipts. Region admission reuses that machinery; it does not add a parallel-only notion of correctness.
- [Durable typed protocols v1](../language/durable-typed-protocols-v1.md) defines wire schema identity, versioned envelopes, correlation IDs and typed rejection. Cross-process device messaging keeps those rules; an in-process device session does not inherit durable storage.
- [Numerical semantics v1](../language/numeric-semantics-v1.md) remains authoritative for overflow, rounding and reassociation. §6.3 only states when a proof may *license* reassociation; it never changes a numeric result silently.
- [Full AOT feature coverage v1](../language/full-aot-feature-coverage-v1.md) and the [cooperation checkpoints](../proposals/cooperation-checkpoints-v1.md) contract are not relaxed. Every parallel unit and every device kernel admission is metered and precompiled.
- [Gradual verification v1](../proposals/gradual-verification-v1.md) already draws on Pia's proof-obligation model. This RFC applies that policy to parallel/device admission and to protocol transitions, one obligation at a time.

## 4. Proof obligations for parallel and device regions (Pia-inspired)

### 4.1 Obligation classes

Every admission condition from the Bend direction becomes a named obligation with an owner, a default discharge method and a failure mode. IDs are stable so the conformance registry and diagnostics can refer to them.

| ID | Obligation | Generated when | Typical discharge | Failure mode |
| --- | --- | --- | --- | --- |
| O1 | **Purity** — the region has no actor, I/O, clock, random, FFI or suspension effect | Any `par` region | Effect inference (already typed) | Typed rejection, no artifact |
| O2 | **Finite bound** — input length or iteration count is finite and bounded | `par map`, `par reduce`, `spread` | Intervals + `requires` bound | Typed rejection / admission failure |
| O3 | **Owner or disjoint writes** — every written location has one owner or a proved-disjoint partition | Two branches with writes | Presburger on affine index maps | Typed rejection, witness indices |
| O4 | **Associativity** — the reduction operator is associative over the element type | `par reduce` | `law` clause or proved law | Typed rejection |
| O5 | **Identity** — the reduction has an identity element | `par reduce` | `law` clause | Typed rejection |
| O6 | **No escape** — no borrow, lease or result outlives the region | `par do`, device region | Ownership/liveness (already typed) | Typed rejection |
| O7 | **Termination measure** — recursive parallel calls descend a checked measure | Recursive `par` | `decreases` clause (candidate) | Typed rejection |
| O8 | **Bounded resources** — depth, fan-out, queue, live bytes and fuel within declared caps | Any admitted region | Interval arithmetic on constants | Admission failure |
| O9 | **Device eligibility** — the region's operations are device-safe, and a required device exists | `par on gpu` | Effect facts + provider admission | Fail closed, no CPU fallback |

`O1`, `O6` and `O9` are largely consequences of Atto's existing typed facts; the new work is making them *named* goals that a report can enumerate, and making the remaining obligations decidable in a documented order.

Candidate author surface (not parsed by any current compiler; **this exact example is a negative admission case** until its checked-overflow obligations are proved):

```atto
fnc i64 <- total_score(Sequence<i64> scores)
  requires scores.length <= 65536;
  decreases scores.length;
  law associative Integer.checked_add;
  law identity Integer.checked_add 0;
::
  ^ par reduce 0 over scores with
      |a: i64, b: i64| : i64 -> Integer.checked_add(a, b);
end
```

`law` and `decreases` are candidate clauses. `requires`, `ensures` and `invariant` already exist. A backend that cannot evaluate a `law` clause must reject the reduction; it must not assume associativity from the operator's spelling.

**Checked integer addition is not unconditionally associative.** For i64 inputs MAX, 1, -1, the left grouping overflows while the right grouping succeeds with MAX. The converse is possible as well. A representable final mathematical sum and a length bound do not prove that all intermediate checked operations succeed. A `law` clause is an obligation, never a user assertion that overrides the numeric contract.

For a candidate tree reassociation the compiler must establish that all intermediate sums in both the reference order and the proposed tree are representable, or establish a stronger verified domain invariant (for example, nonnegative i64 leaves with a proved total at most MAX). If the proof is absent, retain the reference ordered fold where supported, or reject a parallel transformation that requires reassociation. Preserve typed failure and its ordering; do not silently switch to wrapping or saturating arithmetic. The identity law with zero is separate and does not establish associativity.

Reference SMT obligations and counterexamples: [conformance #2023](https://github.com/atto-lang/atto-platform-conformance/pull/2023), `formal/pia-par-checked-reduction-v1.smt2` on the conformance draft branch (not in this repository). This is a model-level obligation, not compiler execution evidence.

### 4.2 Ordered discharge tiers

A goal is settled by the first tier that decides it. The tier is recorded per goal so a report can distinguish cheap structural facts from solver results.

1. **Typed / effect fact.** Purity, ownership, liveness and effect membership come from the existing type and effect systems. No solver.
2. **Interval arithmetic.** Lengths, capacities, fan-out, fuel, checked-integer ranges and loop trip counts. This is the Pia `[intervals]` analogue.
3. **Presburger / affine reasoning.** Index expressions, partition disjointness, dependence distance for vectorization, and aliasing between buffers. Pia's Presburger use for affine goals is the model.
4. **SMT (Z3-class).** Non-affine arithmetic, quantified invariants and protocol reachability that the earlier tiers cannot decide.
5. **Escalation or trust.** A goal the pipeline cannot decide is either escalated to a separately reviewed trusted lemma (with a named assumption) or **left unproved and rejected**. It is never silently treated as true.

Tier order is part of the contract: a backend may not report an interval-provable fact as solver-proved, and may not skip a tier to a solver without recording that it did so.

### 4.3 Counterexamples

A failed obligation reports a witness in source terms. The minimum content is the obligation ID, the source span and values for the parameters or indices that break it:

```text
error: O3 disjoint partition not proved
  region: normalize (values.atto:12:9)
  counterexample: i = 3, j = 3, write index = 2*i and 2*j - 2
  hint: partition by `i` only, or add `requires values.length % 2 == 0`
```

Rules:

- A counterexample is evidence about the *obligation*, not proof that the program is wrong for all inputs. The diagnostic says "not proved" when the solver cannot decide and "fails" only on a model.
- Counterexamples must not leak host pointers, tenant identities, private source paths or device handles. Values are rendered from the source-level domain.
- A negative fixture must parse as a paired positive and produce no guest artifact (§8).
- A solver timeout is reported as `skipped`/`unknown`, never as `proved`.

### 4.4 Proof-driven erasure

When an obligation is proved, the redundant runtime check may be removed — but only under stated conditions:

- The check corresponds to a proved obligation in the same AOT manifest entry.
- The proof is bound to the exact source tree and the exact lowering (kernel variant, worker class, numeric mode).
- Removing the check cannot change observable behavior, failure identity or cancellation cleanup.
- If the proof is stale, missing or revoked, the check is **restored**, not assumed. A build that cannot produce the binding rejects in strict mode.

This is where Pia's "proved, then erased" discipline is valuable: proved bounds checks and proved integer checks disappear from the kernel, while the manifest still records that they were obligations. Erasure is an optimization justified by evidence, never a license to drop safety.

### 4.5 Certificates, staleness and advisories

Each admitted region carries a **proof receipt** containing at least:

- obligation IDs and their discharge tier;
- hashes of the region's source span, typed IR summary and emitted kernel/worker variant;
- the identity and version of the checker (compiler, solver, interval engine, Presburger library);
- the assumptions it relied on (trusted lemma names, provider ABI, target profile);
- whether any goal was skipped.

Reject a receipt when the source, lowering, checker identity or dependency hash does not match. A checker advisory (a known-bad solver or rule version) revokes affected proofs and forces re-verification. The AOT artifact records receipts; a runtime cannot mint a new one and cannot run a region whose receipt is absent when strict mode is enabled.

Proof caching is keyed by the *queries*, not by the compiler binary that encoded them, so a cache hit still means the same logical obligation was solved. Cached reuse must preserve the checker identity and assumption set in the receipt.

### 4.6 Verification determinism and budget

Verification is part of the build, so it must be reproducible:

- A fixed input tree, checker set and option set yields the same obligation IDs, tiers and verdict classes, independent of host load.
- Solver work has a declared budget. Exhausting it yields `unknown`, not a pass, and the build reports which goals were undecided.
- Parallel proving (one goal per worker) must not change verdicts; it changes only ordering and wall time.
- The report is stable enough to diff: adding code may add goals, but must not silently reclassify a proved goal as skipped.

### 4.7 "Skipped" is not "proved"

Following the existing spec policy, a skipped goal is a **failure to establish** the obligation. In strict mode it rejects the region; in an explicitly permissive mode it must be recorded as unproved in the receipt and counted separately from proved goals. No documentation-only or host-only check can promote a skipped goal.

## 5. Session-typed device protocols (Par-inspired)

### 5.1 A device session reuses `define protocol`

The host↔device boundary is a protocol, spelled with the same candidate `define protocol` / `state` surface as [Par-inspired verified actor sessions](par-inspired-direction-v1.md). From the host endpoint's perspective:

```atto
define protocol DeviceKernel
    sends Submit, Fence, Cancel
    receives Admitted, Completed, Cancelled, DeviceLost
as
    initial Idle
    state Idle as
        on Submit -> Submitted replies Admitted
    end
    state Submitted as
        on Fence -> Completed replies Completed
        on Cancel -> Cancelled
    end
    state Completed as
        terminal
    end
    state Cancelled as
        terminal
    end
    state DeviceLost as
        terminal
    end
end
```

This is illustrative, not ratified. Direction, role binding, stream cardinality and payload nominal types follow the Par-direction RFC and its open questions. `DeviceLost` is a terminal *fault* state, not a successful completion; a runtime must not map it onto an empty successful result.

### 5.2 Linear leases are endpoints

A device buffer lease is an affine capability, not a pointer:

- It is **moved** into `Submit` and returns only through `Completed`/`Cancelled`.
- Copying, forging, sharing or escaping the lease is rejected (O6; the existing `DeviceRead`/`DeviceWrite` rules still apply).
- Exactly one writer owns a buffer or a proved-disjoint partition (O3). Read-only views may be shared for the duration of the region.
- A stale generation or a lease from a retired incarnation cannot be re-admitted; correlation follows the [Par correlation model](par-inspired-direction-v1.md#p3-correlated-reply-and-incarnation-model).
- Cancellation settles the obligation exactly once. "Requested cancellation" is not "device quiescent": the lease is released only after a provider-authenticated terminal fence.

### 5.3 Tree topology as a deadlock-freedom argument

Par's structural claim is that communication shaped as a tree cannot deadlock. Atto adopts the structural part, not the calculus:

- A region's wait/session graph must be a forest of trees rooted at the submitting carrier. A branch may depend on its own inputs and on children it owns; it may not wait on a sibling, a peer session or an unrelated actor.
- Fan-in is a tree reduction with a compiler-emitted join, not an arbitrary wait-for graph.
- A protocol graph with a cycle that is not a checked finite self-loop is rejected before artifact emission. A self-loop (for example repeated `ReadFile` or repeated `Fence` on an open batch) is a finite state loop, not a progress theorem.
- Multiparty device fan-out is admitted only when the topology and the join order are both emitted in the manifest. "The provider will figure it out" is not an argument.
- Device completion is event-driven. A carrier holding an actor state lock must not wait on a device event; the session step is a nonparking continuation.

This does not prove liveness under arbitrary provider failure. It removes user-constructible wait cycles, which is the property the type system can actually defend.

### 5.4 Correlated completion receipts

Completion must be attributable to one submission:

- Each `Submit` mints a conversation identity (incarnation + monotonic sequence) that the completion echoes.
- A completion for an unknown, stale or already-settled conversation is rejected as a no-op; it never publishes a result.
- Exactly-once *local* settlement is not exactly-once distributed delivery; the receipt rules in the [Par correlation](par-inspired-direction-v1.md#p3-correlated-reply-and-incarnation-model) and [unified lifecycle](par-inspired-direction-v1.md#p4-unified-bounded-identity-unary-lifecycle) models remain the reference abstraction. Concrete counter widths still require the checked-arithmetic evidence in [Par u64 identity](par-inspired-direction-v1.md#p6-concrete-unsigned-identity-arithmetic).
- Retries are new submissions. An ambiguous submission is `OUTCOME_UNKNOWN` until reconciled against provider evidence, never silently replayed.

### 5.5 Capacity and backpressure are protocol state

Queue capacity, in-flight limit, batch size and device quota are declared bounds (O8). Exhaustion is a typed protocol outcome (`Admitted` with backpressure, or a typed rejection), not an unbounded wait and not a dropped message. This mirrors the existing durable-protocol rule that unsupported or overflow messages produce typed failures rather than disappearing.

### 5.6 What "safe messaging" adds here

- **Nominal payloads.** A protocol message carries a nominal schema identity; structural matches are not enough at a tenant boundary.
- **Tenant and isolation.** A session belongs to one tenant and one isolation domain. Cross-tenant batching of parallel regions or kernel launches is rejected (matching the GPU acceptance contract).
- **Generation fencing.** Every endpoint and buffer is generation-fenced; stale generations are rejected at admission, not detected after publication.
- **No ambient authority.** A planner recommendation, a scheduler hint or a "device available" probe never grants launch authority; the protocol transition does.
- **Typed failure vocabulary.** `DeviceLost`, `Cancelled`, `Rejected` and `OUT_OF_FUEL` are distinct outcomes with distinct cleanup, not one generic error.

## 6. GPU and CUDA-facing contract

### 6.1 Eligibility and admission

A region reaches a device only when O1–O9 are discharged and the target profile admits the operations. The compiler emits every kernel variant at build time. An `on gpu` requirement that cannot be satisfied rejects; it never falls back to CPU silently. A policy-driven `auto` placement is allowed only when both lowerings are present in the artifact and observationally identical.

### 6.2 Memory obligations

- Writes are exclusive or proved disjoint by affine analysis (O3). The Presburger tier is the expected discharge for `2*i`, `i+1` and tiled access patterns.
- Shared memory is an owned tile with a declared lifetime; a tile cannot escape the region or be aliased by a second writer.
- Read-only inputs may be shared across branches; a shared mutable capture is rejected before emission.
- Atomics are not admitted in v1. A later atomic extension must state order, scope, initialization and reclamation, and prove absence of data races; it cannot enter as an ordinary effect.
- A device buffer is a typed, generation-fenced lease (§5.2), never a raw host pointer.

### 6.3 Numerics

Floating-point reassociation is licensed only by an explicit mode with a stated tolerance or error bound, consistent with [numerical semantics v1](../language/numeric-semantics-v1.md) and with Pia's position that reassociation is a licensing decision rather than a default. A float `par reduce` without a qualifier is an ordered fold; a plain parallel float reduction that would require reassociation is rejected. An approximate result is never reported as bitwise parity with the ordered result.

Integer overflow remains a typed failure. Proved no-overflow obligations may erase the checked-add trap only under §4.4; the failure identity in unproved code is unchanged.

### 6.4 Device loss and fences

- Device loss is a cohort fault reported through the existing supervisor/CONTROL path, not a fabricated empty result.
- Completion, cancellation and loss are reported by the provider after a terminal fence; a cancellation request alone is not quiescence.
- A host carrier must not spin, park or block on a device queue while holding a state lock, a borrow, an actor turn or a lease.
- Memory reclamation follows the existing lease/arena rules; a failed region releases each branch result and each device lease exactly once.

### 6.5 AOT and no runtime code generation

Nothing here relaxes [Full AOT feature coverage](../language/full-aot-feature-coverage-v1.md):

- No source compiler, interpreter, JIT, NVRTC, runtime PTX/SPIR-V/Metal compilation, runtime specialization, dynamic kernel load or plugin-supplied parallel code.
- The parallel-region manifest and the proof receipt are emitted with the artifact. A runtime that cannot honor an entry fails closed.
- The scheduler may vary *when* admitted code runs; it may not vary *what* code exists, *which* algorithm was selected, or *what* the result is.

### 6.6 Cost accounting

Proof cost and runtime cost are separate and both reported:

- **Verification:** goals raised, per-tier counts, solver resource counts, wall time and undecided goals per build, so a proof regression is visible.
- **Execution:** device transfer, queue wait, kernel time, reduction overhead, warm/cold start and worker count. Benchmarks must not compare an ordered float path with an approximate one, or a compiled kernel with a host model.

## 7. What this adds to the Bend-direction surface

The Bend direction supplies the surface (`par do`, `par map`, `par reduce`, `par on gpu`) and the admissibility list. This RFC adds, without replacing it:

1. Named obligations O1–O9 with tiers, witnesses and receipts.
2. Proof-driven erasure of redundant region checks, bound to the manifest.
3. A session-typed host↔device protocol with linear leases and correlated completion.
4. Tree-topology admission as a structural deadlock argument.
5. A certificate/staleness/advisory story that makes an AOT build auditable after the fact.
6. Separate verification-cost and execution-cost reporting.

## 8. Acceptance gates

Every gate reports per backend and per target as `passed`, `failed`, `unsupported` or `not_executed`. No gate may be inferred from a documentation-only, source-only or host-only check.

| Gate | Required evidence |
| --- | --- |
| V0 — registry/oracle | Host-only registry integrity, blob identity and reference-model checks. This is the only gate the companion draft touches. |
| V1 — obligation coverage | A compiler enumerates O1–O9 for the admitted corpus; each positive discharges with a recorded tier; each negative fails with a stable obligation ID and witness. |
| V2 — tier soundness | Interval- and Presburger-proved goals are independently re-checked by an SMT query or a documented decision procedure; a deliberately wrong tier claim is rejected. |
| V3 — erasure under binding | Proved bound/overflow checks disappear only with a matching receipt; deleting or mutating the receipt restores the check or rejects the build. |
| V4 — certificate staleness | A changed source blob, kernel variant, checker identity or advisory set invalidates the receipt; the stale build fails closed. |
| V5 — protocol linearity | Lease copy/share/escape, stale generation, reply-without-submit, double settlement and post-cancel publication all reject with typed outcomes; a paired positive settles exactly once. |
| V6 — topology and progress | A cyclic wait/session graph rejects; a boundary tree drains under a saturated worker pool with no deadlock, no parked joiner and no starvation of supervision/CONTROL carriers. |
| V7 — device evidence | A compiled region executes on an identified physical device with a provider-attested fence, oracle match, bounded memory and a preserved actor-determinism result. A host model, emulator or fake provider cannot satisfy V7. |
| V8 — AOT audit | The artifact contains every kernel variant, the region manifest and the proof receipts; no runtime codegen path is reachable; a missing or mismatched manifest entry fails closed. |

Evidence rules:

- Pin exact source HEAD and tree, compiler digest, checker/solver versions, fixture blob, target/provider/device identity and exact commands.
- Executed runner steps must be nonzero. `steps=[]`, `null`, skipped or cancelled jobs are **NOT_EXECUTED**.
- Run negative mutations: claim associativity without a law, remove the disjointness obligation, weaken a tier to "trusted", delete a receipt, stale a generation, allow a lease copy, admit a wait cycle, replace the helping join with a parking join, add runtime kernel compilation, publish before the terminal fence. Each mutation must fail its gate.

## 9. Non-goals

- No new execution model, actor semantics, GC or allocator.
- No second parallel surface beside the Bend-direction `par` constructs.
- No imported Pia or Par runtime, compiler or process calculus as the canonical semantics.
- No JIT, NVRTC, runtime kernel compilation, dynamic algorithm selection or plugin-supplied parallel code.
- No automatic GPU placement for arbitrary effects, allocations or unbounded loops.
- No claim that proved obligations imply total program correctness, termination, fairness or multiparty deadlock freedom.
- No performance, CUDA-parity or cost claim in this RFC.
- No claim that any current backend parses, checks, proves, lowers, dispatches or executes the candidate surface.

## 10. Open questions

1. Should O1–O9 be author-visible clause names (`law`, `decreases`) or compiler-generated goals with optional author hints, as Pia does for its default goals?
2. Which tier is normative for disjointness: Presburger only, or Presburger plus SMT for non-affine cases? What is the declared fallback when both are undecided?
3. Is a proof receipt a new artifact section, or an extension of the existing contract-refinement receipt format? Who may mint one?
4. How should erasure interact with real-time profiles, where a restored check could violate a deadline?
5. Can the device session reuse `define protocol` unchanged, or does device placement need a role/placement annotation that actor protocols do not?
6. What is the smallest useful guaranteed-progress claim: acyclic topology plus bounded admission, or a stronger helping-join liveness property for specific queues?
7. Should protocol-level and region-level certificates be combined into one manifest entry, or kept separate so a protocol checker and a numeric checker can be versioned independently?
8. How does an advisory revoke a proof in an already-deployed artifact without allowing a runtime codegen fallback?
9. Which parts of the Pia tier order are portable across the Rust, Java, LLVM, .NET, Cranelift, Forge and JS backends, and which must be `unsupported` per backend?

## 11. Provenance and references

- Pia project: <https://pia-lang.dev/>, <https://github.com/pia-language/pia-lang>.
  - [How verification works](https://pia-lang.dev/verification/): goals, intervals, Z3, counterexamples.
  - [ADR 0012](https://pia-lang.dev/adr/0012-floating-point-reassociation/): licensing float reassociation and FMA.
  - [ADR 0020](https://pia-lang.dev/adr/0020-presburger-for-affine-goals/): Presburger arithmetic for affine goals.
  - [ADR 0027](https://pia-lang.dev/adr/0027-coroutines-and-race-freedom/): structured tasks and race freedom.
  - [ADR 0050](https://pia-lang.dev/adr/0050-senders-and-receivers/) and [ADR 0106](https://pia-lang.dev/adr/0106-senders-and-receivers/): one protocol for sequential, parallel and async pipelines.
  - [ADR 0053](https://pia-lang.dev/adr/0053-protocols-checked-by-z3/): protocols and deadlock checked with constrained Horn clauses.
  - [ADR 0060](https://pia-lang.dev/adr/0060-spread-v0-ownership-and-runtime/): `spread` ownership proved one iteration at a time.
  - [ADR 0062](https://pia-lang.dev/adr/0062-cost-bounds-in-contracts/): cost bounds as contracts.
  - [ADR 0068](https://pia-lang.dev/adr/0068-gpu-compute-through-spirv-and-metal/): proved GPU compute through SPIR-V and Metal.
  - [ADR 0089](https://pia-lang.dev/adr/0089-shared-loop-invariants/): loop invariants shared at a collective.
- Par language: <https://par.run/>, <https://github.com/par-team/par-lang>.
  - Tree-shaped communication, session types, automatic concurrency and the absence of deadlocks are the properties this RFC borrows structurally.
- AttoLang: [Par-inspired verified actor sessions](par-inspired-direction-v1.md), [Bend-inspired implicit parallel v1](bend-inspired-implicit-parallel-v1.md), [design-by-contract v1](../language/design-by-contract-v1.md), [contract refinement v1](../language/contract-refinement-v1.md), [GPU actor backend acceptance](../architecture/gpu-actor-backend-acceptance-v1.md).

This RFC is a direction, not a commitment. Normative adoption requires a reviewed grammar/type/effect amendment, a checker design with a defined tier order, and executed cross-backend evidence under §8.
