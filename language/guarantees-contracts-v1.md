# RFC: `guarantees` contracts, proof obligations and evidence levels

**Status: DRAFT / source-design proposal.** A `guarantees` annotation is a contract to discharge, not a self-certified assertion. This document does not claim that any compiler currently proves these properties.

## Summary

Add a structured `guarantees` contract to callable, module and actor declarations. It names properties that an implementation promises to preserve and requires machine-readable evidence showing how each property was established.

The proposal builds on [chapter 00's guarantee/profile distinction](../spec/00-scope-and-status.md), [the unified effect model](unified-inferred-effects-v1.md), [chapter 08 security boundaries](../spec/08-isolation-and-permissions.md), and [chapter 11 conformance](../spec/11-conformance.md).

## Proposed source form

Illustrative candidate:

```atto
define module SecureStorage as
    requires [
        capability<FileRead>,
        capability<FileWrite>
    ]

    guarantees [
        memory_safe,
        no_secret_export,
        bounded_allocation(max_bytes = 1048576)
    ]

    // declarations
end
```

Callable-level form:

```atto
fnc parse_packet(input: Bytes) -> Result<Packet, Error>
    guarantees [
        memory_safe,
        no_out_of_bounds_access,
        deterministic
    ]
    // implementation
end
```

The grammar is deliberately provisional. It must be reconciled with existing `with` effect upper bounds, `throws/raises/panics` contracts, and the proposed capability parameter syntax. A guarantee must never grant a permission or erase an inferred effect.

## Guarantee vocabulary and strength

Guarantees must be typed, versioned predicates rather than arbitrary free-form strings. Initial families:

| Family | Candidate properties | Required evidence |
| --- | --- | --- |
| Memory | `memory_safe`, `no_use_after_free`, `no_out_of_bounds_access`, `no_data_races` | Ownership/type proof, bounds proof or runtime-enforced checks, concurrency proof |
| Effects | `no_filesystem_access`, `no_network_access`, `no_process_spawn`, `no_secret_export` | Closed transitive effect/capability analysis plus enforcement evidence |
| Determinism | `deterministic`, `stable_serialization` | Explicit-input/environment model, deterministic scheduling/codec rules where applicable |
| Resource | `bounded_allocation(max_bytes=N)`, `bounded_queue(capacity=N)`, `bounded_stack(max_bytes=N)` | Static bound, runtime admission proof and target measurement as required |
| Concurrency | `actor_state_isolated`, `bounded_mailbox`, `eventual_termination` | Ownership proof, TLA+/model check, or explicit scheduler/environment assumptions |
| AOT/ABI | `full_aot`, `abi_compatible(version=...)` | Link-time closure proof, artifact inspection and executable target evidence |

This initial vocabulary is a registry proposal, not a claim that every predicate is decidable or supported.

Evidence must classify each property as one of:

- **PROVEN_STATIC:** discharged by a sound compiler analysis/proof over the complete reachable program.
- **ENFORCED_RUNTIME:** enforced by trusted runtime checks at every relevant operation.
- **PROVED_TARGET:** established only for a named hardware/OS/compiler/runtime profile.
- **MEASURED:** backed by reproducible measurements; measurement is not a universal proof.
- **TRUSTED_ASSUMPTION:** supplied by a named external contract or audited component, with version and provenance.
- **UNVERIFIED:** unresolved; cannot satisfy a required guarantee.

A single contract may have multiple obligations. For example, `memory_safe` may require static ownership evidence plus runtime bounds enforcement at an FFI boundary. The evidence report must not collapse these into a single green flag.

## Proof scope and composition

1. **Transitive closure.** Check every reachable callee, closure invocation, virtual target, intrinsic, generated helper, destructor, defer/finally path, runtime/stdlib function and FFI import. An unknown target means the guarantee is unresolved, not vacuously true.
2. **Assumptions are explicit.** Record imported module hashes, FFI summaries, runtime version, target profile, host policy and any environmental assumptions.
3. **Composition.** A caller may rely on a callee guarantee only when the callee's exact version and proof/evidence receipt are pinned and its preconditions are met.
4. **Subtyping and overrides.** An override may strengthen guarantees but must not invalidate guarantees promised by its base/interface. Generic and higher-order contracts carry proof obligations through specialization and invocation.
5. **No claim laundering.** A source annotation, README, unit test, benchmark or successful host-only workflow cannot itself establish a guarantee.
6. **Invalidation.** Changing source, dependencies, compiler, runtime, FFI, target profile, capability set or optimization pipeline invalidates affected receipts unless a trusted checker establishes they remain valid.
7. **Separate safety from liveness and cost.** Absence of memory errors does not prove termination; a bounded queue does not prove eventual processing; purity does not prove hard-real-time behavior.

## Diagnostics and build behavior

In a strict profile, the compiler/linker must reject a required guarantee with an unresolved obligation or emit an explicitly nonconforming artifact only when the build requested an advisory report rather than an enforced contract. The default must not silently downgrade a required guarantee.

Diagnostics should identify the failed predicate, source origin, call path, missing evidence, invalidated receipt and any environmental assumption.

## Verification plan

- `GUARANTEE-CLOSURE-001`: unknown dynamic dispatch/FFI prevents a closed guarantee.
- `GUARANTEE-OWNERSHIP-001`: memory-safety guarantee rejects use-after-move and aliasing violations.
- `GUARANTEE-EFFECT-001`: no-network guarantee rejects transitive network effects and requires no network capability.
- `GUARANTEE-SECRET-FLOW-001`: secret-to-public flows require explicit, typed declassification.
- `GUARANTEE-RESOURCE-001`: allocation/queue/stack bounds cover exceptional paths, cleanup and generated code.
- `GUARANTEE-COMPOSITION-001`: pinned callee evidence composes only under its preconditions.
- `GUARANTEE-INVALIDATION-001`: changing compiler/runtime/dependency/target invalidates or rechecks the receipt.
- `GUARANTEE-LIVENESS-001`: do not infer liveness from safety-only proofs.

Evidence receipts must include exact source/compiler/runtime/dependency identities, target, proof engine/version, assumptions, executed fixture IDs and results. Formal proofs should be machine-checked; tests and measurements supplement but do not replace proofs.

## Compatibility and open questions

- Select a canonical grammar and scope (callable, module, actor, package).
- Establish the initial stable predicate registry and parameter typing.
- Specify how guarantees are inherited and refined across interfaces and overrides.
- Define the evidence receipt format and trusted verifier boundary.
- Decide which guarantees are mandatory in strict AOT, untrusted-actor and hard-real-time profiles.
- Integrate with the existing unified effects/capability IR without duplicating those analyses.

## Independent resource accounting (proposed refinement)

Resource predicates must specify their accounting scope, unit, limit, lifetime and admission boundary. A byte limit does not imply an element or operation limit: zero-sized elements still consume logical slots and may incur metadata, destructor or scheduling work. Preserve the collection storage contract in PR #474 and the subtree budget model in PR #553; this section introduces no new source grammar or collection API.

For each independently bounded dimension, admission requires a nonnegative requested charge no greater than limit minus current charge, using checked arithmetic. Multi-dimensional admission is atomic: failure leaves all counters and ownership unchanged. Reserve peak live charge, including temporary storage and metadata, before publication. Cancellation and cleanup release only the reservation they own, exactly once; an uncertain external outcome does not justify premature refund. A logical payload byte bound is not a physical memory or execution-time bound.

Additional target cases (NOT_EXECUTED): zero-byte elements at count limit; count below limit but byte limit exhausted; overflow at maximum representable charge; failed second dimension leaves first unchanged; competing admissions cannot overcommit; duplicate cancellation cannot refund twice; temporary relocation exceeds peak budget despite acceptable final size. Bounded abstract models must state atomicity assumptions; actual allocator, mailbox and guest execution evidence remain separate obligations.
