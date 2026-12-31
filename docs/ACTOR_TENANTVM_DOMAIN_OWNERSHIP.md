# Actor- and TenantVM-domain ownership and borrow checking

Status: proposed; AI-assisted draft for maintainer review. This document does not establish implementation parity.

## Model
An actor is a logical ownership domain independent of its scheduler thread. Private actor heaps are not inherently security boundaries. Trusted actors may run outside TenantVMs; untrusted guest actors are confined to their TenantVM incarnation. Distinguish logical owner, physical allocation region, allocator provenance, lifetime, borrow state, access capability, mobility and security domain. Thread migration does not change actor ownership. Same-thread execution does not relax isolation.

Rust Send and Sync address safe thread transfer and shared access, respectively; neither implies cross-heap relocation, serialization or authority to cross a sandbox. Proposed compiler properties (names provisional): Send, Sync, Transferable, Shareable, ActorLocal, HeapIndependent, Relocatable, Serializable, Migratable, Checkpointable, Pinned. Infer structurally over reachable fields, captures and resources; opaque FFI requires verified contracts. These are independent predicates, not synonyms.

## Boundary rules
| Boundary | Required checks |
|---|---|
| Thread to thread | thread safety and lifetime |
| Actor to actor | ownership, reachable graph, allocator compatibility, mailbox lifetime |
| Host to TenantVM | authorized typed import, validation, quota, guest representation |
| TenantVM to host | authorized typed export, validation, resource accounting |
| TenantVM to TenantVM | explicit mediation and independent authorization of both sides |
| Machine to machine | wire schema, capability policy, reconstruction, failure protocol |

No raw host pointer or private heap reference may cross an untrusted boundary. A handle is not authority unless validated for rights, domain, incarnation and lifetime. Revocation, stale handles, bounds, quotas and malicious payloads must be checked. Shared memory across a sandbox is optional, explicitly authorized and bounded, never an implicit consequence of ownership transfer.

## Operations
- Move: consume source ownership, reject incompatible outstanding borrows, transfer the reachable owned graph or reject unsupported edges. Logical move need not physically relocate memory. Preserve allocator provenance; never free through the wrong allocator.
- copy!: shared readable view; no writer while readers exist. Require accessible backing storage and independent retention; a private heap cannot implicitly become shared. Reject or require explicit conversion if sharing is unsupported.
- copy!!: independent deep copy with owned storage; define graph alias preservation and reject unsupported resources or cycles rather than silently duplicating authority.
- Scoped borrow: ordinary asynchronous mailbox messages cannot contain arbitrary borrowed references. A separately specified structured protocol may permit a borrow only if lifetime, cancellation, termination and suspension are proven safe.
- Remote move: encode and reconstruct; local pointers are never wire values. Logical ownership and delivery semantics are distinct; retry must not duplicate exclusive authority.
- Pinned resources cannot be relocated; transfer of an authorized stable handle may be separately allowed without moving its referent.

## Invariants
DOW-001: at most one exclusive mutable accessor, or multiple readable accessors with no writer.
DOW-002: every reference is live and authorized for its domain.
DOW-003: ownership transfer preserves reachability and allocator provenance; source use after move is rejected.
DOW-004: mailbox/in-flight state retains ownership until accepted, returned or reclaimed exactly once; cancellation and receiver death cannot leak or double-free.
DOW-005: sandbox crossing requires explicit authority and validated representation independent of thread safety.
DOW-006: checkpoint, fork, migration and hot replacement cannot retain invalid domain-local references or duplicate exclusive capabilities.
DOW-007: single-thread and multithread execution preserve identical ownership semantics.
DOW-008: full AOT and compiler-managed reclamation, no interpreter or tracing GC dependency.

## Transfer protocol
Source-owned -> prepared -> in-flight/mailbox-owned -> receiver-owned, or rejected/returned/reclaimed. Define linearization point and failure ownership for enqueue, backpressure, cancellation, receiver crash and shutdown. A failed send must specify whether ownership returns or is consumed. For distributed transfer, durable transaction IDs, deduplication and fencing are needed where exclusive authority survives failures; do not promise exactly-once network delivery. Model supervisor restart and incarnation changes. Shared backing must survive source termination until final authorized reader retires.

## Implementation principles
Track domains, ownership, lifetimes, effects, capabilities and mobility in ownership MIR and verify before backend lowering. Use static analysis and AOT-generated codecs/destructors; runtime checks for dynamic identities, quotas and authorization. Small inline values, detachable allocations/regions and immutable shared buffers may enable zero-copy where legal; deep copy or serialization otherwise. Optimization must preserve observable ownership, failure and security semantics. No mandatory runtime metadata when static proof suffices.

## Planned test matrix (not executable evidence)
| ID | Positive case | Negative or fault case |
|---|---|---|
| DOW-001 | shared readers retire then writer resumes | write during shared borrow |
| DOW-002 | authorized shared region | private heap reference or escaping borrow |
| DOW-003 | owned graph move and deep copy independence | use after move, nested local reference, wrong allocator |
| DOW-004 | enqueue and receive | cancellation before/after enqueue, full mailbox, receiver crash, shutdown |
| DOW-005 | typed host/guest import/export and mediated VM-to-VM transfer | forged/stale handle, raw pointer, denied capability, malformed payload, quota exhaustion |
| DOW-006 | checkpoint/migrate transferable graph | pinned relocation, stale incarnation, duplicated exclusive authority on fork/retry |
| DOW-007 | same fixture single/multithread and thread rescheduling | isolation regression on same thread |
| DOW-008 | AOT artifact and deterministic reclamation instrumentation | interpreter fallback, tracing-GC dependency, leak/double free |
Add .atto positive/negative fixtures, typed diagnostic IDs, runtime fault injection, allocator counters and executable guest tests. Test host->VM, VM->host, VM->VM, actor->actor and remote paths independently; test nested captures, graph aliases, resource handles and async suspension. Record backend, exact head, profile, runner steps, artifact and results. Status: NOT_IMPLEMENTED for missing feature, NOT_EXECUTED for absent/zero-step execution, PARTIAL for incomplete coverage, FAILED for actual failures, VERIFIED only for evidenced passing coverage. Qualify Java, Rust, LLVM, .NET, Cranelift, JS, Forge and Wasmtime according to supported AOT profiles; never infer parity from documentation. Rust-only test tooling.

Related repositories: https://github.com/atto-lang/atto-spec and https://github.com/atto-lang/atto-platform-conformance.

## Lifecycle and durable transfer qualification extensions

These cases extend DOW-003/004/005/006; DOW-009..014 are candidate IDs in spec PR #1119. The matrix is a coverage contract, not claimed execution. Each backend must supply positive and negative executable guest results; host reference is separate.

| Case | Required observation | Failure injection / negative |
|---|---|---|
| DOW-009a | Detached backing retained across actor termination, forward move and receiver retirement; instrument allocator generation, resource identity and release count | Wrong allocator, premature free, non-detachable VM pointer, dropped final lease before destructor |
| DOW-010a | Commit then source death: live destination accepts exactly once | Source death precommit rejects without consuming; cancellation vs commit |
| DOW-010b | Receiver death before accept returns to live sender; both dead reclaims once | Race accept/return/reclaim/stop; receiver death after accept retires receiver inventory |
| DOW-010c | VM teardown revokes all endpoints before settlement; guest->host move preserves only independently retained backing | Same dying VM must not receive returned ownership; stale VM vs actor epochs |
| DOW-011 | Trusted authenticated endpoint accepts only matching exact live destination; source alone can request cancel subject to policy | Forged/foreign tokens, stale actor/VM incarnations, wrong role, revoked capability, unauthorized boundary |
| DOW-012 | Reopen pending and terminal durable snapshots; reconstruct typed bytes and disposition together | Lost ack, torn/unpublished write, corruption, rollback, competing writer, disk full, failed sync, restart and stale authority |
| DOW-013 | Compact resolved prefix and retain persistent issuer/sequence watermark | Attempt compact pending; replays after reopen/compaction, wraparound, missing history |
| DOW-014 | Resource conservation across finite traces and an independently checked inductive/refinement proof | Inject duplicate ownership, missing resource, invalid transition, stale graph edge |
| MIR-TRANSFER | Real typed ownership MIR proves every normal and abnormal successor preserves movement and cleanup obligations | Callback capture escaped loan, use after move, failure branch missing return/reclaim, wrong provenance, effect erasure, unverified FFI |
| AOT-TRANSFER | Executed .atto guest local actor, VM-mediated and durable scenarios in supported profiles; inspect AOT artifact and allocation/reclamation counters | Interpreter fallback, tracing guest GC, unauthorized raw pointer, backend-dependent behavior |

### Receipt matrix (initial status)

| Backend | Positive guest | Compile-time negative | Runtime fault/retirement | AOT + zero-guest-GC |
|---|---|---|---|---|
| Java | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |
| Rust | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |
| LLVM | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |
| .NET | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |
| Cranelift | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |
| JS | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |
| Forge | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |
| Wasmtime | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |

Required receipt: backend and version, exact source/compiler/runtime and spec revisions, fixture ID and hash, target/profile (including concurrent default vs explicit serial actor and single/multithread guest), actual runner/step identities, compiler diagnostic or runtime outcome, AOT artifact identity, ownership inventory and allocator counters, and independent reproduction. For durable cases record crash point, storage authority epoch, recovered disposition, replay result and payload digest. Never mark VERIFIED from a host reference, compile-only pass or zero-step job; unsupported profile needs explicit justification. No invented syntax fixtures; pin accepted grammar and actual ownership MIR API first.

Reference implementation: [lifecycle #530](https://github.com/atto-lang/atto-common-source/pull/530) (37/37 executed host tests, exact head `ef1d576d801b8400792d461c95cd1a0057f85dca`, [run](https://github.com/atto-lang/atto-common-source/actions/runs/52198520144)); [durable #531](https://github.com/atto-lang/atto-common-source/pull/531) (draft; validate current head separately). Neither establishes actual guest parity. 
