# 27 — Actor heaps, stacks and hot upgrade

> Related draft on [actor ownership, incremental compilation and supervisor upgrades](../proposals/actor-ownership-and-supervisor-upgrades-v1.md). It proposes a policy replacement extension for ordinary supervisors. Current hot-loading eligibility remains unchanged.

**Status: normative target; partially implemented** (see the status table at the end).
Builds on [chapter 25](25-receive-invocation-stacks.md) (per-invocation stacks) and the
supervisor hot-upgrade contract. This chapter decides what an actor owns in memory,
and what happens to that memory when the actor's code is replaced.

## 1. One private heap per actor incarnation

1. Every actor incarnation owns exactly one **actor heap**. This includes SHARED actors:
   SHARED changes dispatch and shared-domain eligibility, never heap aliasing.
   A supervisor owns an actor heap only if it is also an actor (an Erlang-style
   supervisor process, chapter 13). A supervisor that is not an actor owns no
   actor heap; its child registry and CONTROL state live in the runtime control
   plane (decision D1 in `proposals/control-loop-owner-decisions-v1.md`,
   amended 2026-11-30).
2. The heap is addressed by **unsigned 32-bit actor-relative offsets** on every host,
   including 64-bit hosts. An offset:
   - is not a host pointer, a JVM reference or a CLR reference, and grants no authority;
   - is meaningful only inside its own heap;
   - is never serialized, sent in mail, or accepted from another actor.
3. One heap is at most 4 GiB of addressable space. Data larger than that goes into
   sharded or DOP regions (chapter 10), or into explicitly granted external regions,
   never into a wider pointer.
4. The heap is built on **arenas**: bounded slabs or pages, explicitly freed by
   compiler-emitted drops (chapter 4). It is not traced by a garbage collector. Backend
   bookkeeping objects (facades, metadata) may be managed. The heap's payload bytes may
   not be.
5. The heap is charged against the actor policy's `maxHeapBytes`, against the memory limit
   of every supervisor above it ([chapter 18](18-runtime-guarantees.md)) and against the
   runtime's aggregate budget, per slab. An allocation past any of these limits fails, and
   charges nothing.
6. Only the owning incarnation's own turns may touch the heap. That includes its
   receive invocations, child Task turns and resumed continuations. Any other thread
   or actor is refused, including a foreign actor holding a captured reference.
7. The heap is retired only after **physical quiescence**:
   - no running or suspended turns;
   - no outstanding read loans, FFI or I/O pins, or timers.

   Retirement scrubs the payload before the memory is reused or freed. If an
   outstanding loan blocks retirement, the incarnation is quarantined; pinned memory is
   never freed.

### 1.1 Elastic process memory (owner-directed target, 2026-12-17)

The 4 GiB limit is strictly a private actor heap boundary, not a process or logical actor-state ceiling. Preserve unsigned 32-bit private offsets. Explicitly authorized external regions outside the heap may exceed 4 GiB and use checked 64-bit logical addressing or equivalent segmentation. The aggregate process guest-memory target is at least 108 GiB of simultaneously live, accessed state on a provisioned host, not a maximum. Shared external backing is charged once, with separate capability and quota enforcement. See [stateful actors and elastic process memory v1](../architecture/stateful-large-heaps-v1.md) for ownership, reclamation, backend strategies and qualification requirements. This target is NOT_EXECUTED.

### Runtime-enforced heap access

A private arena is not an access-control boundary merely because it is separately
allocated. The actor-heap isolation guarantee requires compiler/runtime enforcement
on every guest access path.

- Every heap reference is bound to a trusted owner tuple
  `(execution_domain_id, execution_domain_generation, actor_id,
  actor_incarnation, heap_id)`. For tenant-owned actors, the execution domain
  is the `TenantVM`. Owner metadata is authenticated runtime state; guest-supplied
  identifiers and raw offsets never establish authority.
- Before dereference, the runtime MUST establish that the current execution
  context belongs to that exact owner tuple and validate offset arithmetic,
  allocation extent, bounds and alignment. A compiler-generated access lease may
  amortize checks only when it is non-forgeable and valid for the complete
  access lifetime. It may cross suspension only where the existing pinned-frame,
  alias and cancellation rules prove that safe. Callback/FFI boundaries and
  actor/domain switches MUST revalidate authority; cancellation, retirement or
  an owner-generation change invalidates the lease.
- A reference owned by actor A MUST NOT be dereferenceable by actor B, even if
  it is captured in a closure, task or continuation, copied as integer bits,
  reconstructed from an offset, or passed through a host helper. Forged, stale,
  recycled, cross-domain, cross-actor, cross-incarnation and out-of-bounds
  references MUST fail closed before guest memory is read or written. Equal
  numeric offsets in different heaps identify unrelated locations.
- Raw native pointers or unrestricted JVM/CLR references into an actor-private
  heap MUST NOT be exposed as transferable guest references or cross an actor
  or tenant boundary. An explicitly permitted FFI pin remains scoped to its
  owner and declared lifetime; it does not grant another actor access.
- Cross-actor communication uses bounded, typed messages or an explicitly
  admitted ownership transfer. If either endpoint is isolated, the receiver MUST
  use independent backing for the entire guest payload graph, including
  immutable data. Copy or serialize and reconstruct it. Moving the original
  backing or sharing a frozen graph is forbidden across that boundary.
  Where both endpoints permit it, payload graphs may cross by a proved move
  (`take!`), copy (`copy!` / `copy!!`), or permitted frozen sharing
  (`share!`) under the transport rules in [chapter 04](04-ownership-and-memory.md)
  and [Mailman actor delivery](../language/mailman-actor-delivery-v1.md).
  Mutable references and raw pointers never cross as aliases.

This is a runtime-enforced memory boundary inside the TenantVM, not a separate
OS process or hardware address space. It does not replace TenantVM isolation.
It also does not by itself serialize concurrent turns of the same actor:
scheduling and conflicting state access remain governed by
[chapter 05](05-actors-and-state.md) and
[chapter 22](22-concurrency-and-shared-ownership.md). A backend that cannot
enforce these rules MUST report the relevant isolation profile as
`UNSUPPORTED` or `DENIED`; separate allocation alone is not evidence.

## 2. Stacks

Chapter 25 governs:
- one logical stack per live receive invocation and per child Task;
- a serial actor has exactly one;
- a continuation resumes the **same** stack.

This chapter adds where the frames live and who pays for them.

8. A suspended invocation's frames (locals, operand state, return point and cleanup
   state) are **actor-owned storage**, charged to the actor that owns the invocation.
   The backend chooses where:
   - in the actor heap;
   - in a per-actor frame arena;
   - in host frames whose size is counted against the same quota.

   The frames are released when the invocation completes, fails or is cancelled.
9. A stack is bound to the **code generation** it started under: its frames refer to
   that generation's code and that generation's state layout. A stack is never
   rewritten to new code (see section 3).

### 2.1 Fixed continuation reservation profile (proposed)

For a restricted execution profile, associate each live invocation or child task i with a conservative fixed reservation R(i), covering its maximum simultaneously live stack/continuation bytes and cleanup reserve. R(i) must include any temporary coexistence of native and materialized frames, alignment, metadata and runtime overhead charged by the profile. Do not infer R(i) from source call depth alone. If a backend cannot bound or account for any of these bytes, this profile cannot certify it.

Maintain charged bytes C = sum of R(i) over all admitted, not physically released invocations, including running, suspended and cleanup phases. Admit a new reservation only when R(i) <= budget - C, using checked arithmetic. Parking, resuming and entering cleanup preserve the reservation: carrier release is not frame release. Refund exactly once, after cleanup and physical frame quiescence. A rejected admission changes neither live reservations nor charge. These rules apply independently of whether the backing storage is preallocated or dynamically admitted; zero allocation requires a separate proof of reuse.

Induction over these abstract transitions proves 0 <= C <= budget and equality to the live reservation sum: admission adds one fitting reservation, phase changes preserve it, and release removes exactly one existing reservation. Since every live invocation's charged physical footprint is at most its reservation by assumption, the sum bounds simultaneously retained bytes. A runtime must separately prove identity/generation binding, atomic accounting, pin and cleanup quiescence, and target-specific footprint correspondence. The sequential model assumes valid invocation identities and quiescence before the release action; it is not a concurrent scheduler proof.

The executable companion exhaustively explores all reachable states for three slots, independent weights 1 through 3, and budgets 0 through 9. It compares incremental accounting against recomputation from live slots after every permitted or rejected transition. It explicitly exercises parking, resuming, cleanup, release and exact-budget admission. This is an abstract bounded model plus an informal inductive argument, not compiler or runtime qualification.

### 2.2 Invocation generation refinement (proposed)

A reservation slot may be reused only after the preceding invocation has completed cleanup and physical release. Each admission advances a nonwrapping generation. A phase transition or refund applies only to the live slot and its matching generation. The identity is part of the runtime's checked invocation record, not a guest-supplied authority. At generation exhaustion a slot cannot be admitted again within this profile; a separately verified incarnation/identity transition is required. Do not reuse a counter by wrapping it.

Induction on linearized abstract transitions preserves both the charge invariant in section 2.1 and monotonic generation. Admission advances the generation while adding exactly one fitting reservation. Other valid transitions preserve the generation, and release removes precisely the matching live reservation. Rejected transitions leave the abstract state unchanged. Consequently a previously released generation cannot affect a later reservation, and a slot never receives two concurrent reservations. This assumes atomic transitions, independent identity admission and physical quiescence before release. It does not prove lock-free memory ordering, asynchronous I/O cancellation, or target frame byte bounds.

The executable reference compares an incremental transition implementation with an independent phase-indexed relation and recomputed charge for all reachable states with two slots, weights 1/2, budgets 0 through 4, and generation cap 3. The finite cap is a verification parameter, not a production generation width.

## 3. Hot upgrade

A hot upgrade replaces an actor incarnation's code generation `N` with `N+1`. The
incarnation keeps its identity and its `ActorRef`s. A **restart**, by contrast,
creates a new incarnation (see section 4).

### 3.0 Scope and linkage independence (owner decision, 2026-12-13)

**Only actor implementations are eligible for live hot loading and hot upgrade in the current Atto language contract.** This is a normative scope restriction, not a claim that any backend implements the feature. A supervisor qualifies only when it is itself an actor; a non-actor supervisor may coordinate an upgrade but its control-plane implementation is not a hot-upgrade target.

The following are distinct dimensions:

| Concept | Meaning |
| --- | --- |
| Static linking | Resolve package code into an artifact at build/link time. |
| Dynamic linking | Resolve separately built, admitted dependencies at startup or another explicitly supported load point. |
| Hot loading | Stage an admitted new actor implementation while the containing runtime remains running; staging is not activation. |
| Hot upgrade | Transactionally publish a replacement actor code generation on the same live incarnation, preserving the identity and obligations specified below. |

Dynamic linking does **not** imply hot loading or hot upgrade support, nor does it authorize live rebinding of existing non-actor code. Ordinary dynamically linked packages, standalone functions (including pure functions), classes, methods, modules, interfaces, records, enums, generic specializations, foreign libraries and runtime subsystems are not independently hot-loadable or hot-upgradeable. An ordinary dependency can be admitted at a qualified load point and pinned to its binding; a compatible replacement may be selected for a subsequent process execution. No guest-controlled arbitrary loader or live symbol replacement is implied.

An actor image may contain generation-private helper functions, types and other implementation dependencies. They may change **as part of the actor image** if their dependency closure is validated and references are generation-bound; this is not independent replacement of a helper or of a shared live dependency. Shared non-actor bindings and instances must not be mutated or silently redirected. If a new actor requires incompatible shared dependencies, reject the upgrade or use a separately planned process replacement.

AOT and linkage are independent: an actor candidate may be compiled ahead of time and staged through a target-qualified image loader, or selected from prelinked versions where explicitly supported. No JIT is required or permitted as an implicit fallback. A sealed static target may reject live loading entirely; prelinked version activation is not evidence of dynamic linking. Ordinary dynamic linkage alone is not evidence of actor upgrade support. See [package linkage profiles](../language/package-linkage-profiles-v1.md) and [actor deployment API](../architecture/actor-deployment-api-v1.md).

A supported actor hot upgrade MUST satisfy the remaining drain, generation, migration, publication and mail rules in this chapter, including independent authorization, compatible protocol/effect/capability contracts, and retention of code until physical quiescence. Reject unsupported targets or non-actor upgrade requests before changing live dispatch, state or ownership. Do not silently fall back to restart. Broader live replacement of non-actor code requires a future explicit language-owner decision and separate verification.

### 3.1 What survives, and what does not

| Owned thing | Hot upgrade (same incarnation) | Restart (new incarnation) |
| --- | --- | --- |
| Identity, `ActorRef`s, supervisor, group memberships | kept | new incarnation id; `spawn` references resolve to the new incarnation (chapter 18); handles bound to the old incarnation fail |
| Heap | kept, or migrated into a new heap (3.3) | new heap, from durable state if declared; the old heap is scrubbed and retired |
| Running and suspended stacks | **drained on generation N**, never migrated (3.2) | cancelled; defers run (chapter 7) |
| Queued mail | kept; migrated or rejected (3.4) | carried over per restart policy (chapter 18) |
| Code generation leases | released as generation-N invocations end | all released |

### 3.2 Stacks drain, they do not migrate

10. The upgrade first **freezes admission of new invocations on generation N**. Mail
    keeps queueing, up to mailbox capacity.
11. Every invocation that is running or suspended on generation N, including
    continuations awaiting I/O, finishes **on generation N's code**. A continuation
    carries `(incarnation, code generation)` and resumes only with that generation.
12. The drain has a deadline. When it expires, the upgrade policy decides:
    - **cancel:** cancel the remaining generation-N invocations at their next
      safepoint; defers run within the unwind reserve; or
    - **roll back:** abandon the upgrade, keep generation N and resume admission.

    The supervisor chooses the policy. Waiting never blocks a carrier.
13. Generation-N and generation-N+1 invocations never run at the same time on one
    incarnation. This is what makes the heap migration in 3.3 sound: no old frame can
    observe a new layout, and no new frame can observe an old one.

### 3.3 Heap continuity and migration

14. Each code generation declares the **state schema** of its heap: layout, field
    types and offsets of the actor's persistent state.
15. If the schemas are identical, the heap is kept as is. Offsets are actor-relative,
    so no fixups are needed.
16. If the schemas differ, a compiler-checked **migration function** `migrate(N -> N+1)`
    runs as one CONTROL turn, after the drain:
    - it reads the old heap and writes a **new** heap;
    - it is total and bounded, and performs no I/O and no `await`;
    - it translates offsets explicitly; there are no raw pointers to rewrite.
17. The switch is atomic. Under one publication, the runtime installs:
    - the new code generation;
    - the new heap;
    - the new epoch.

    Ingress then resumes. The old heap is retired under the section 1 rules, after
    every generation-N lease has gone.
18. If migration fails or overruns its budget, the upgrade rolls back:
    - the old heap and generation N stay installed;
    - the new heap is scrubbed and retired;
    - the actor's state is unchanged.

    Copy-then-switch is what makes rollback possible.

### 3.4 Mail across an upgrade

19. Mail queued under generation N is delivered to generation N+1 only if its message
    type is unchanged, or a declared message migration converts it. Mail that cannot
    be converted is rejected to its sender as a typed failure. It is never dropped
    silently, and never delivered against the wrong type.

## 4. Restart

20. A restart creates a new incarnation. It gets:
    - a new heap, initialized from declared durable state or from `on_start`;
    - new stacks;
    - a new incarnation id, which fences every handle, ticket and continuation bound to
      the old incarnation. A reference from `spawn` addresses the actor instance, so it
      stays valid and resolves to the new incarnation
      ([chapter 18](18-runtime-guarantees.md)).

    The old incarnation's stacks are cancelled (defers run). Its heap is retired after
    quiescence, as in section 1.

## 5. Backend mapping

| Backend | Heap | Frames | Upgrade substrate |
| --- | --- | --- | --- |
| Java / GraalVM | `ActorNativeArena`: direct-buffer slabs, u32 actor-relative offsets; `ActorLinearMemory` pages over it. Facades and metadata are JVM-managed (minimum GC, not zero GC). | Truffle frames, bounded by `LogicalStackQuota`; arena `TaskFrame` for persistent task state | `ActorRef.upgrade(ActorUpgrade)`: freeze, drain, rebind or migrate copy-then-switch, rollback, queued-mail filter (host Behaviors; compiled source actors fail closed until the compiler emits state schemas) |
| LLVM / native | Compiled source actors own an `ActorOwnedI64Heap` (scalar i64 slots, 64-bit slot handles). `ActorArena` + `ActorRegionV1` provide the u32-offset arena (`OresActorOffset32`; hardened for 32-bit hosts in #1872; 8-byte natural alignment for 64-bit fields, the i386 `alignof(int64_t) == 4` trap) but only as a host ABI, not yet behind source actors | Per-actor logical frame arenas (#1537, open) | Native supervisor lifecycle FSM (#864, open) |
| .NET | `ActorArena`, one per actor of every kind and bound to the incarnation: `NativeMemory` persistent and scratch regions outside the CLR GC, int32 offsets (non-negative, so u32-compatible), at most 64 MiB, turn-scoped (`ActorArenaTurn`). Opened at spawn by `ActorRuntime`, and by `OresVmHost.RegisterActor` for compiled source actors, whose state words live in it (8 bytes per field) and are scrubbed and refunded at retirement (atto-source.net 5ed2444f). `ActorNativeAggregateStore` still builds its own unfenced `ActorNativeArena`; it is not wired to any actor and must move onto the actor's `ActorArena` before compiler lowering uses it | `ActorExecutionStack`, one per actor (`ActorStackBytes`); per-invocation stacks are pending | None yet |
| Wasm / rs | Per-actor linear memory, which is natively 32-bit | Call-depth quota (atto-source.rs #261) | Re-instantiation per incarnation (planned) |

## 6. Conformance

1. Two actors of every kind write different values at the same heap offset and each
   reads back its own. SHARED is included.
2. Heap access from another actor's turn, or from a non-carrier thread, fails closed.
3. An allocation past `maxHeapBytes` fails, without a partial charge.
4. Retirement refunds the budget exactly once and closes the heap. An outstanding read
   loan blocks retirement and quarantines the incarnation.
5. During an upgrade, a generation-N continuation resumes on generation N's code, and
   no generation-N+1 invocation starts until the drain completes.
6. A schema-changing upgrade reads the result of `migrate` from the new heap. A failing
   `migrate` leaves generation N and its unchanged heap installed.
7. Mail of a removed message type is rejected to its sender after the upgrade.
8. A restart's new incarnation cannot be reached through handles, tickets or
   continuations bound to the old one. A `spawn` reference reaches the new incarnation.
9. Actor B cannot read or write actor A's heap using a reference captured
   in a closure, task or continuation, reconstructed from an offset, or passed
   through a host helper. The rejection occurs before guest memory access.
10. Forged, stale, recycled, cross-domain, cross-actor and cross-incarnation
    references fail closed, including when two actors use the same numeric
    offset in their distinct heaps.
11. Raw native/JVM/CLR pointers into actor A's heap cannot be transported to
    actor B or another tenant. Any explicitly admitted FFI pin remains bound
    to A and its declared lifetime; callbacks cannot use it under B's identity.
12. Typed message transfers using the admitted move, copy and frozen-share
    operations preserve their distinct ownership semantics and never create
    an untracked mutable alias in the receiving actor. For an isolated endpoint,
    test both directions and reject shared backing even for immutable subgraphs.
13. Cached access proofs/leases cannot be replayed after owner-generation
    changes, cancellation or retirement; suspension/resumption and callback/FFI
    paths preserve or revalidate the proof exactly as its declared lifetime allows.

## 7. Status (2026-11-20)

| Item | Java | LLVM | .NET | Wasm |
| --- | --- | --- | --- | --- |
| One heap per incarnation, all kinds | **yes**: legacy Java runtime PR 3164 | yes, but a scalar i64 heap | **yes** (`ActorArena` at spawn; compiled source actors' state in it since atto-source.net 5ed2444f) | per-actor memory, host only |
| u32 offsets | yes | arena/region ABI only; source actors use 64-bit slot handles | yes (int32, at most 64 MiB) | yes (native) |
| Turn-scoped access | yes | yes (owner/turn fences) | yes | host only |
| Frames charged to the actor | quota only | #1537 (open) | per serial actor | depth quota |
| Hot upgrade drain + migrate | **yes** for host Behaviors (legacy Java runtime, `ActorHotUpgradeTest`); compiled source actors fail closed | no | no | no |
| Restart = new incarnation + new heap | **yes** (`SupervisorStrategy`, #3174) | no | no | no |
| Drain deadline policy (rule 12) | **yes**: ROLL_BACK, and CANCEL (cancels owned Futures; cleanup runs on N; rolls back after a second deadline) | no | no | no |
| Rejected queued mail (rule 19) | handed with its sender to the plan's `onRejected` sink and counted; the typed reply is the plan's job | no | no | no |
