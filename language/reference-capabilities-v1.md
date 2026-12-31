# Reference capabilities v1 — actor-safe authority for references

**Status: PROPOSAL / TARGET ONLY.** This document proposes a capability algebra for AttoLang. It does not ratify parser syntax, certify a compiler, define a runtime ABI, or establish backend parity. It is additive to the ownership/effects/lifetime and Mailman contracts; conflicts must be reconciled before implementation is admitted.

## 1. Goals

Every reference must have statically checkable authority answering:

1. Which allocation/region does it designate?
2. Who owns that region?
3. May this reference read, mutate, transfer, or observe identity?
4. In which actor, task, tenant, and memory domain may it be used?
5. What lifetime, incarnation, and generation bound that authority?

The type system must prevent data races and untracked mutable aliases without requiring tracing GC. Runtime capabilities must enforce any authority that cannot be proved statically, especially dynamic leases and cross-domain access.

This proposal adopts the useful guarantees of Pony-style reference capabilities, Rust-style affine ownership/borrowing, and Atto's actor, tenant, task, AOT and distributed-runtime contracts. It does not copy Pony's exact syntax or claim that Pony permits arbitrary shared mutable access.

## 2. Capability algebra

The following are semantic capability constructors, not yet accepted source spellings:

| Capability | Read | Mutate | Transfer | Share | Meaning |
|---|---:|---:|---:|---:|---|
| `iso` | yes | yes | yes, by consuming authority | no while mutable | Unique isolated owner of a reachable mutable graph |
| `val` | yes | no | yes | yes, immutable | Transitively immutable/frozen graph |
| `ref` | yes | yes | only by proven move/recovery | no | Mutable reference confined to its authorized actor domain |
| `box` | yes | no | only if its underlying authority permits | not by itself | Read-only view; does not imply global immutability |
| `trn` | yes | yes | by consuming transition authority | no while mutable | Isolated mutable value eligible for a verified transition to `val` |
| `tag` | identity only | no | identity handle only | identity only | Non-dereferencing identity reference |

The type checker must distinguish a read-only *view* (`box`) from an immutable *object* (`val`). A `box` view cannot mutate through that view, but another permitted owner may mutate the underlying allocation; therefore it cannot automatically be shared across actors or retained as a globally immutable snapshot.

Likewise, `tag` grants identity comparison/lookup only. It must not permit field reads, method calls that inspect state, pointer casts, serialization of object contents, or a covert route to a dereferenceable reference.

## 3. Atto ownership operations and capability interaction

Existing canonical ownership operations remain authoritative:

- `take!` consumes an owning authority and moves it to a new owner.
- `borrow!` creates a bounded read loan.
- `borrow! mut` creates a bounded exclusive mutable loan.
- `share!` publishes only a transitively immutable, eligible value.
- `copy!` and `copy!!` retain their separately specified shallow/deep copy semantics.

No spelling may bypass the capability checker. The type checker must reject use-after-move, mutation through read-only views, aliasing mutable loans, escapes past lifetime bounds, and an attempt to turn a view into stronger authority.

Capability weakening may be permitted only where sound (for example, `ref -> box` within the same authority domain and lifetime). Capability strengthening requires a proof or runtime-minted grant; casts, annotations, generic inference, reflection, FFI and deserialization cannot manufacture authority.

### 3.0 Conservative first-slice conversion contract (candidate)

The initial strict profile admits only the following transitions. This table
restricts the implementation slice, not the complete future capability algebra.
An identity operation on a capability preserves its existing linearity and does
not duplicate an owner. All transitions require live source authority.

| Transition | Required conditions |
| --- | --- |
| `iso/ref/trn/val/box -> box` | Same actor and memory domain; projected read-loan scope, including all derived views |
| Any capability to local `tag` | Same actor and memory domain; no dereference or implicit lifetime extension |
| `iso/trn -> val` | Consuming freeze; complete graph proof, no mutable external alias or live conflicting loan, same actor/domain |
| `val -> val` share | Transitive graph proof and independent boundary/lifetime admission; no mutable authority |
| `iso -> iso` transfer | Consuming move, complete graph proof, no mutable external alias or live loan, independent transfer/domain admission |

Every unlisted conversion, including direct recovery of ref to iso, is
unsupported in this first slice. Cross-domain share/transfer describes an
abstract authority transition, not permission to transport raw local addresses.
Remote identity handles, graph recovery, pinning and FFI require separate
qualified rules. This table composes with chapter 04 and #528: capability,
retaining frontier, region, generation and physical cleanup are independent
obligations. A Boolean graph claim is not a compiler-generated graph witness.

An executable finite host model is provided at
`tests/reference-capability-conversion-model-v1.test.mjs`. It enumerates
five transitions, all 36 capability pairs and eight Boolean premises,
with five deliberately defective admission controls. It does not establish
compiler extraction, graph completeness, runtime transport or guest parity.

### 3.1 Recovery and transition

A `trn` to `val` transition is allowed only when the compiler proves that no mutable aliases, outstanding loans, captured closures, deferred actions, FFI references, pinned tasks or external handles can mutate or observe the graph as mutable. The transition consumes the `trn` authority and invalidates all mutable views. If proof is unavailable, reject the transition or require a real deep copy; never silently freeze shared mutable state.

Recovery of an `iso` value from a local structure is allowed only after whole-reachable-graph alias analysis proves uniqueness. Uniqueness cannot be inferred from a raw pointer, reference count, naming convention, or a host-side oracle.

### 3.2 Generic code

Generic functions and data types must preserve capability variables and constraints through substitution, specialization, virtual dispatch and separate compilation. A generic body must not assume stronger authority than its declared bound. Monomorphization or devirtualization must not widen rights. If an implementation cannot preserve capability constraints across an ABI boundary, it must reject the instantiation before emitting an artifact.

## 4. Scoped access leases — Atto extensions

Pony-style reference capabilities are static authority classes. They are not themselves a substitute for Atto's tracked runtime leases. This proposal defines two distinct lease modes as runtime-minted, affine handles:

- **READ_LEASE:** multiple authorized readers may coexist; no writer may be active.
- **WRITE_LEASE:** exactly one authorized writer; no readers or other writers may be active.

A lease is bound to allocation/region identity, owner, actor ID and incarnation, tenant, memory domain, task/continuation generation, rights, nonzero ticket, ticket generation, and bounded expiry/quiescence policy. The handle is not a raw pointer and cannot be forged from user data.

Rules:

1. Reserve all required permits before making a lease visible.
2. Reader acquisition conflicts with an active writer; writer acquisition conflicts with every reader and writer.
3. Lease release is exactly once. Duplicate, stale, cross-tenant, wrong-domain and generation-mismatched release attempts fail closed.
4. Cancellation and actor STOP revoke future admission immediately but cannot reclaim memory while a task or derivative continuation may still dereference it.
5. Reclamation waits for verified quiescence and fences stale generations before reuse.
6. A live lease cannot cross an `await`, `select`, `yield`, actor send, closure escape, FFI boundary or task migration unless a separate pinned-frame/continuation contract proves the entire access lifetime.
7. The scheduler must not block a carrier thread while waiting for a lease. Contention parks the logical task through scheduler-integrated wait queues.
8. No lease grants access beyond its owner actor, tenant and admitted memory domain.

### 4.1 Local versus remote leases

A local memory lease is valid only inside a compatible shared-memory domain. It must never be serialized as a pointer or transported to another process, WASM linear memory, isolate or machine.

Remote access requires a separate distributed protocol with authenticated authority, bounded server-side leases, epochs/fencing tokens, renewal/expiry semantics, partition and timeout behavior, crash recovery, revocation, and consistency guarantees. A remote lease is a protocol capability, not a local dereferenceable reference. It must define what happens during network partitions and cannot promise immediate global revocation without a coordination assumption.

## 5. Actor and task boundaries

- Mutable `ref` access is confined to its owning actor domain unless a tracked exclusive lease explicitly authorizes a temporary access path.
- Immutable `val` graphs may be shared only when every reachable node and resource satisfies transitive immutability, Sendable/Sync eligibility and lifetime requirements.
- `iso` transfer consumes the sender's authority atomically at the delivery commit point. Before commit, failure restores the sender's authority; after commit, receiver failure does not resurrect it.
- Actor identity, incarnation, tenant and memory-domain checks are independent of type-level capability checks.
- A task spawned inside an actor may access captured mutable state only through a compiler-proven task-frame/actor ownership rule. A closure cannot make an otherwise local mutable reference transferable.
- Actor state guards, Mailman delivery modes, protected state and supervisor CONTROL paths retain their own semantics. A reference capability never grants access to another actor's protected state or CONTROL authority.
- Task cancellation must quiesce all derived accesses before releasing loans, freeing arenas or reusing allocations.

## 6. Whole-graph, closure and resource rules

Capability checks apply transitively to classes, structs, records, tuples, collections, flattened values, closure environments, recursive/cyclic graphs, buffers and nested resources.

A compiler-generated graph witness must account for cycles and repeated aliases, visibility/private fields, inheritance, custom copy hooks, identity-sensitive values, resource handles and layout/version identity. An unknown edge, unsafe pointer, unmodeled FFI resource, finalizer, native handle or custom hook invalidates a proof unless an explicit sound contract covers it.

A closure capture is an alias edge. Moving a closure moves its captured ownership as one graph; copying a closure requires a proven copy plan; sharing requires a transitively immutable capture graph. A borrowed capture cannot outlive its loan.

## 7. Memory management and zero-GC profile

The capability algebra supports, but does not by itself prove, zero-GC execution. Reclamation requires a separate lifetime/escape proof and runtime retirement protocol.

For actor-private arenas, reclamation is permitted only after:
1. mailbox admission is fenced;
2. all actor tasks and derivative continuations are cancelled or completed;
3. all leases and borrows are quiescent;
4. external/native resources have deterministic cleanup;
5. stale actor, task, lease and allocation generations are invalidated;
6. no cross-domain or FFI escape remains.

A failed proof means defer reclamation or reject the unsafe operation; never free memory optimistically. Reference counting alone is not a proof of unique mutable ownership or safe cycle reclamation.

## 8. Formal invariants

Implementations must establish at least these invariants over typed CFG/MIR and runtime transitions:

- **I1 Unique mutable authority:** each mutable allocation has at most one owning authority, except explicitly admitted exclusive lease authority.
- **I2 No data races:** every pair of concurrent accesses to an allocation is read/read or ordered by exclusive ownership/lease.
- **I3 No forged strengthening:** no source construct or ABI input can manufacture stronger capability rights.
- **I4 Lifetime safety:** no dereference occurs after the authority's region, task, actor incarnation or generation has expired.
- **I5 Atomic transfer:** ownership is consumed exactly once at a linearization point; abort before commit restores authority.
- **I6 Frozen transitivity:** a `val` graph contains no reachable mutable alias or resource with mutation authority.
- **I7 Lease exclusion:** active READ_LEASE and WRITE_LEASE sets obey reader/writer exclusion.
- **I8 Quiescent reclamation:** memory is reclaimed/reused only after all accesses are quiescent and stale generations are fenced.
- **I9 Tenant/domain isolation:** no capability crosses a tenant or incompatible memory domain without a separately authorized protocol.
- **I10 Closure completeness:** capture/escape analysis includes nested closures, deferred cleanup and exceptional paths.

## 9. Required verification strategy

The independent verifier must consume typed places, canonical allocation roots, projection paths, capability transitions, loan begin/end events, CFG edges (including loops/backedges), cleanup/unwind paths, task/actor identities, effect summaries and generation events. It must independently inventory every use/escape and compare it against the frontend's and lowering's events.

Use SMT where the property is expressible as a finite transition relation; use exhaustive bounded state exploration for lease and mailbox races; use differential tests across compiler frontends and backend execution for observable behavior. SMT UNSAT or host-model success is not compiled-guest evidence.

Required adversarial families include:
- alias creation through assignments, fields, containers, generics, traits/interfaces and virtual dispatch;
- nested and cyclic graphs, repeated aliases and closure captures;
- CFG joins, loops, early returns, throw/raise/panic, defer/recover and cancellation;
- capability weakening and forbidden strengthening;
- trn-to-val with and without hidden aliases;
- send failure before commit, success at commit and receiver crash after commit;
- lease contention, cancellation, task migration, duplicate release, ABA/generation reuse and STOP races;
- forged envelopes, wrong tenant/domain, stale actor incarnation and untrusted FFI;
- zero-GC arena retirement with outstanding descendants and native resources.

Every negative guest case must produce a stable diagnostic and no guest artifact. Every positive case must execute compiled guest code and assert observable results. Record exact source/compiler/runtime/fixture SHAs, tree/blob integrity, toolchain, real runner steps, guest commands, outputs and verifier results. A zero-step/no-runner check is NOT_EXECUTED.

### 9.1 Reuse existing conformance work

Do not create parallel models for already-covered mechanisms. Reconcile this capability registry with these active conformance drafts and preserve their exact source/proof provenance:

- [atto-platform-conformance#778](https://github.com/atto-lang/atto-platform-conformance/pull/778): channel-send ownership, move escrow, restoration and local lifetime gates. Reuse its transfer linearization and failure-atomicity traces.
- [atto-platform-conformance#804](https://github.com/atto-lang/atto-platform-conformance/pull/804) and [#805](https://github.com/atto-lang/atto-platform-conformance/pull/805): typed memory IR field projections, verified storage identity and generation. Reuse their checked projection/storage facts rather than inventing a second memory-IR witness.
- [atto-platform-conformance#880](https://github.com/atto-lang/atto-platform-conformance/pull/880): sealed actor-state read/write loan and generation-fencing traces. Extend these traces for capability admission, revocation and quiescent release rather than duplicating the abstract simulator.

These are related work, not proof that the complete reference-capability algebra is implemented. Their model/host-only status and backend execution gaps remain unchanged. Before implementation or ratification, map each capability case to an existing fixture, add only uncovered cases, and identify one canonical owner for every transition invariant.

## 10. Rollout and compatibility

1. Ratify the semantic algebra and conversion table before selecting parser spellings.
2. Add typed-MIR capability identities and verifier events without weakening existing ownership checks.
3. Add frontend diagnostics and negative no-artifact tests.
4. Implement local actor-confined capabilities and immutable sharing.
5. Implement move/recovery and closure/graph proofs.
6. Implement local runtime read/write leases with cancellation and quiescence.
7. Add separate distributed capability protocol only after local proof and failure semantics are established.
8. Qualify each backend independently; unsupported operations must reject before artifact emission.

Do not map capabilities onto raw pointer qualifiers, reference counts, locks or backend-specific types without proving equivalent observable semantics. Do not claim the capability model is implemented until the relevant compiled-guest and runtime tests pass on the exact backend head.

## 11. Open decisions

- Final surface syntax and whether capabilities are suffixes, type constructors, or inferred properties.
- Whether `ref` is actor-local by default or bound to an explicit isolation domain in non-actor code.
- Exact recovery rules for nested generic/recursive graphs and user-defined copy hooks.
- Whether `read_lease` and `write_lease` are source-level type constructors, opaque standard-library handles, or both.
- Fairness and cancellation policy for waiting writers/readers.
- Distributed lease consistency guarantees during network partitions.
- Interaction with actor reentrancy, task migration, hot upgrade and native/FFI resources.

These are intentional open decisions; a backend must not invent its own behavior.
