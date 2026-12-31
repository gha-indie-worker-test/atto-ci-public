# Actor isolation independent of physical heap placement (v1 candidate)

Status: OWNER-DIRECTED DRAFT / TARGET; no production backend qualification. This is an explicit proposed amendment to [chapter 27](../spec/27-actor-heaps-stacks-and-hot-upgrade.md) §1, not an assertion that its current mandatory one-private-heap rule has already changed. Chapter 27 requires one logical private heap per incarnation and unsigned actor-relative locators. Replace the mandatory physical heap/arena with a logical ownership domain which may have zero committed payload storage; keep logical isolation, domain/epoch validation, lifecycle, hot upgrade and resource rules. Do not modify existing drafts, grammar or existing artifact ABI silently.

## Independent design axes

| Axis | Candidate policy |
|---|---|
| Authority | Unique actor-incarnation ownership, explicit frozen sharing or separately authorized scoped leases; no physical address confers rights |
| Physical allocation | Default shared process-level **unmanaged** allocator, potentially sharded by tenant/NUMA/carrier; lazy per-actor metadata and payload allocation |
| Private storage | Optional actor-local arena/region, fixed pool or prefaulted bounded heap; independently selectable for locality, deterministic bulk release or realtime |
| Transport | Explicit take!, independently retained share!, copy!, copy!! under existing send rules; zero copy only when lifetime/domain/representation permits |
| Reclamation | Deterministic ownership drops and region retirement, no guest tracing GC; cycles need explicit ownership-safe representation or rejection |
| Accounting | Always account aggregate physical capacity; optional actor-specific ceiling, independent tenant/process ceilings; strict profiles require bounded admission |
| Containment | Logical actor isolation is not OS/process/VM memory isolation; untrusted native actors require independently qualified containment |
| Representation | Existing actor-relative Ref32/Offset32/typed provenance preserved; shared allocator is not a global guest pointer space |

A shared allocator is a physical service, never a shared mutable object namespace. Do not use JVM/CLR tracing-managed guest objects as the default fallback; retain [control and actor unmanaged memory](../language/control-and-actor-unmanaged-memory-v1.md) and [hybrid actor memory](../language/hybrid-actor-memory-v1.md) constraints. Managed host metadata can still incur host GC. Physical slabs may contain allocations for different actors only within an authorized isolation space and with separate validated allocation identities, checked ranges and scrub-before-reuse where required. No raw guest pointer sharing. Tenant/VM boundaries and explicit capability checks remain intact. An unsupported target must reject an explicitly required profile, not quietly switch to a weaker one.

## Logical reference and placement contract

Each incarnation has an owner identity even when empty; do not allocate a private slab or reserve a 4 GiB address range merely to spawn. Preserve current compact actor-relative ABI where implemented. A sparse backing map, per-owner logical offsets or versioned handle indirection are candidate implementations; address-width limits and ABI variants remain explicitly versioned. Do not conflate Chapter 27 direct offsets with hybrid scaled offsets; neither grants ownership or carries a cross-actor wire representation. Select an ABI at build/admission, not by runtime reinterpretation. Physical placement and allocator strategy must not alter equality, checked failures, effect order, cleanup, ownership or scheduler semantics.

- Exclusive transfer: reuse [channel send ownership](../language/channel-send-ownership-v1.md), [Mailman](../language/mailman-actor-delivery-v1.md) and [buffer leases](../spec/memory-pooling-v1.md). Source place is consumed into escrow by an ordinary explicit take; selected-only take remains for select. Failed send recovers through typed ownership outcome, never resurrects the original variable. On admission transfer the allocation authority and logical charge exactly once; rebind recipient descriptor only under trusted allocator/domain validation. Old actor-relative bits cannot become receiver references. When transfer would require moving pinned or arena-revocable backing, deny or use an explicitly permitted and qualified alternative; never label a copy zero-copy.
- Frozen sharing: reuse [shared ownership and guards](../language/shared-ownership-and-guards-v1.md) and [reference capabilities](../language/reference-capabilities-v1.md). Deep immutability, no writable aliases and independent strong lifetime are required; ordinary borrow or read-only view is not frozen. Sender shutdown cannot revoke an independent retain; final retain and active read/pin quiescence precede release. Revocable region shares are separate.
- Actor-local arena: optional private locality and bulk reclamation; outstanding loans/pins/escrow or retained independent payload prevent unsafe retirement. A transfer out of the arena requires transferable backing or a separate move/copy policy; do not bulk-free moved allocations. FFI and async I/O pins keep stable storage until physical completion.
- Hot upgrade/restart: preserve generation-specific logical refs, freeze/drain, migration peak charge, atomic code/state switch, rollback, and stale ticket fencing. An empty actor need not acquire private payload backing on restart. Physical retention of shared payload is independent of actor death.
- Serial and ordinary actors preserve established scheduling and state-sealing contracts; allocator choice does not permit extra concurrent mutable access. Do not change supervisor D1: nonactor supervisor remains control-plane only.

## Accounting and profiles

Distinguish logical owned bytes, retained shared payload, escrow/queued and checked-out bytes, committed physical bytes, allocator metadata/fragmentation, frames/continuations, and reserved-but-uncommitted address space. Charge physical allocation exactly once even with multiple retains; account per-owner logical responsibility and pending destination quota reservation separately (no double-counting as physical allocation). Transfer quota admission is failure atomic, source-to-destination logical charge changes once; physical owner of backing may differ. Shared payload has an explicit accountable budget/lifetime domain with physical charge until retirement, independent of originator. Never refund physical charge on logical STOP or dequeue. Optional actor ceiling absent does not waive tenant/process limits or measured accounting. Checked arithmetic for all byte sums and reservation sizes.

Default shared backing may use dynamic allocation, so does not imply zero allocation or hard realtime. A prefaulted restricted profile must bound allocator metadata, ticket ledgers, mailbox and cleanup; no dynamic fallback. Independent strict GC-free guest / whole-process zero GC / steady-state zero allocation / AOT evidence required. Actor count, resident bytes, committed bytes, latency, fragmentation, cleanup and mailbox load are measured separately; millions of lightweight actors are a goal, not a result.

## Candidate acceptance plan (TARGET, NOT_EXECUTED)

| ID | Observable obligation |
|---|---|
| AM-01 | Empty actors have no eager private payload slab, logical identities distinct even when offsets coincide |
| AM-02 | Shared allocator disjoint ownership, foreign stale locator denied, same numeric offset not authority |
| AM-03 | Eligible same-space take preserves physical payload identity, original source unavailable, charge transferred once |
| AM-04 | Receiver quota failure, mailbox close, cancel, stale generation: no publication or charge leak; typed recovery |
| AM-05 | Independent frozen share survives sender STOP, final retain and loan/pin retirement reclaim exactly once |
| AM-06 | Arena-bound/pinned invalid transfer denied; no implicit copy or lifetime weakening |
| AM-07 | Optional actor cap disabled still enforces process/tenant caps, overflow rejected |
| AM-08 | Arena and shared backing preserve same guest observables; hot-upgrade old/new peak reservation and rollback |
| AM-09 | Logical retirement does not release physical storage early; scrub and generation nonwrap |
| AM-10 | Strict prefault profile rejects unsupported dynamic allocations and managed guest fallback |
| AM-11 | Report distinct committed/reserved/metadata/queue/frame sizes for idle and loaded actor scale sweeps |
| AM-12 | Cross-tenant/worker/process transfers require separate authorization/serialization; no raw Ref32 portability |

Reuse #7, #64, #90, #398, #409, #411, #423, #475/#476, #480, #577 and #627 rather than fork their ownership, allocator, reference or scheduling contracts. Coordinate CBC03/04/05/16/18/19 in [#631](https://github.com/atto-lang/atto-spec/pull/631). All compiler backends java, llvm, net, rs, wasm, js, forge, cranelift, atto, hdl and realtime need explicit target applicability and independent exact-guest evidence; restricted profiles reject unsupported allocation. Existing host reference tests are not parity.

## Comparative research correction

Pony does use [per-actor heaps](https://www.ponylang.io/faq/runtime/) and [actor-local GC](https://tutorial.ponylang.org/appendices/garbage-collection.html); ORCA also coordinates inter-actor references. [BEAM](https://www.erlang.org/doc/apps/erts/garbagecollection.html) uses per-process heaps plus off-heap data. Ruby's [per-Ractor GC proposal](https://redmine.ruby-lang.org/issues/22227?tab=notes) describes shared objspace as its baseline; verify release-specific changes before a public comparison. Rust/Actix ownership and message constraints need not imply per-actor heap allocation. The distinction is logical ownership versus physical backing and collection policy, not a claim that one runtime universally outperforms another.
