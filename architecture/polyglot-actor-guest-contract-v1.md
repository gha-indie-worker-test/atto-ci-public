# Polyglot actor guest contract v1

**Status: DESIGN TARGET / NOT EXECUTED.** This amendment defines a language-neutral actor guest boundary. It does not certify an SDK, ABI binding, compiler, sandbox, or runtime on any backend. It supplements [chapter 05 — Actors and state](../spec/05-actors-and-state.md), [chapter 08 — Isolation and permissions](../spec/08-isolation-and-permissions.md), [chapter 18 — Runtime guarantees](../spec/18-runtime-guarantees.md), [chapter 27 — Actor heaps, stacks and hot upgrade](../spec/27-actor-heaps-stacks-and-hot-upgrade.md), and [Atto Theater v1](atto-theater-v1.md). If this document conflicts with those chapters, record the conflict and fail closed until an owner-approved amendment resolves it.

## 1. Purpose and scope

An actor implementation MAY be authored in any language for which a verified toolchain can produce an admitted guest artifact and binding. The implementation MUST conform to the same Atto actor semantics as a native Atto actor; the source language does not weaken ownership, message admission, supervision, isolation, quotas, failure containment, or lifecycle rules.

The contract separates:

1. **Actor API** — developer-facing types and calls in a language SDK.
2. **Guest ABI** — stable, language-neutral calls and data representation between a guest artifact and the host runtime.
3. **Runtime contract** — observable scheduling, lifecycle, ownership, admission, failure, resource, and authority guarantees.
4. **Binding/profile** — a target-specific mapping (WASM/WIT, JVM/Graal, CLR, native C ABI, or another admitted mechanism) that implements the API and ABI without changing their semantics.

The API is not the ABI. A Rust trait, C# interface, F# module, Java class, or Go package MAY have different idiomatic shapes, but MUST map to the same ABI operations and observable contract.

This document is actor implementation interoperability only. It does not define language-to-language calls, arbitrary foreign object sharing, a new source-language grammar, a network protocol, or distributed actor semantics.

Candidate companion specifications and reference repositories (separate by layer and isolation boundary; none certifies a backend):
- [Actor extension negotiation and checkpoint interchange v1](../language/actor-extension-negotiation-v1.md) & [atto-actor-abi.c](https://github.com/atto-lang/atto-actor-abi.c): stateless C17 actor image/manifest checks, extension negotiation (`ATTO_ACTOR_POLYGLOT_V1`, `ATTO_ACTOR_PROXY_V1`, `ATTO_ACTOR_HOTLOAD_V1`, `ATTO_ACTOR_DURABLE_V1`), upgrade compatibility, and fenced durable proposals.
- [Actor language host and language-neutral API/ABI v1](../language/actor-language-host-abi-v1.md) & [atto-polyglot-actors](https://github.com/atto-lang/atto-polyglot-actors): in-process C11 host (`<atto/actor.h>`) and pull-based FFI bindings (`ATTO_ACTOR_POLYGLOT_V1`).
- [atto-proxy-workers](https://github.com/atto-lang/atto-proxy-workers): out-of-process framed IPC actor workers (`ATTO_ACTOR_PROXY_V1`) over `stdio`, `unix-socket`, `tcp`, and `shared-memory` with fenced listener delivery for OS-confined guest runtimes.

## 2. Artifact admission and identity

Every guest artifact MUST provide a host-validated descriptor, bound to the artifact digest and trusted deployment metadata, containing at least:

- contract name and major/minor version;
- guest ABI version and binding/profile identifier;
- actor implementation identity and declared message schema IDs/versions;
- declared lifecycle, snapshot, restore, cancellation, and suspension capabilities;
- required host capabilities, which MUST be a subset of the deployment's trusted grant;
- declared resource ceilings and any target-specific constraints;
- artifact digest, toolchain identity, target triple/runtime, and build provenance.

The descriptor is descriptive, not authority. Guest-provided claims MUST NOT grant permissions, raise quotas, select a weaker isolation mode, or certify unsupported capabilities. Host policy and verified target support are authoritative. Unknown major versions, mandatory unknown fields, digest mismatch, unsupported features, missing capabilities, or untrusted provenance MUST fail closed before actor publication.

The host mints actor identity, tenant/domain, supervisor relation, incarnation, code generation, mailbox, invocation IDs, capabilities, and resource-accounting records. Guests MUST NOT choose or forge these values.

## 3. Required guest entry points

A binding MUST expose equivalent operations for the following lifecycle. Exact exported symbol names are binding-specific; operation semantics and typed outcomes are stable.

| Operation | Contract |
|---|---|
| describe | Return immutable ABI/actor descriptor; no side effects or authority creation. |
| create | Construct actor-private state from a bounded, validated config frame. Not yet visible to DATA senders. |
| start | Run bounded initialization; readiness is published only after successful completion and host admission. |
| receive | Process one runtime-admitted DATA message/turn or return an explicit bounded continuation outcome. |
| resume | Resume a suspended invocation only with its runtime-issued invocation token and matching actor/code generation. |
| snapshot | Produce a bounded, versioned, pointer-free state image at a runtime-approved quiescent point, if declared supported. |
| restore | Restore only a validated state image matching the declared schema/migration policy; no implicit authority restoration. |
| stop | Gracefully close admission and execute bounded guest cleanup. |
| cancel | Cooperatively cancel a scoped invocation and run bounded cleanup; does not imply force-kill. |
| destroy | Finalize guest instance after host proves no live invocation, borrow, callback, I/O, or memory lease remains. Idempotent at the host boundary. |

A runtime MAY combine operations internally, but MUST preserve their state transitions and observable results. It MUST NOT call guest code after physical retirement. A failed or timed-out lifecycle hook MUST NOT leave the actor published as ready or permit partial child registration.

The actor handler is never called concurrently in a way that violates the actor's declared admission mode or state/borrow rules. Default reentrant/concurrent receive semantics and the serial actor restriction remain those of chapter 05; a binding MUST NOT silently serialize or parallelize turns if that changes observable semantics.

## 4. ABI value and frame model

The portable boundary uses **bounded, versioned data frames and opaque host handles**, not foreign-language object graphs.

A frame has a canonical envelope with:

- fixed-width ABI version and operation/message kind;
- bounded payload length and schema/type identity;
- runtime-issued actor incarnation, code generation, and invocation/correlation token where applicable;
- validated payload bytes in the selected codec profile;
- explicit result/status and bounded diagnostic fields.

All lengths, offsets, element counts, nesting, arithmetic, and memory ranges MUST be checked before access/allocation. A WASM binding MAY use checked (offset, length) pairs into guest linear memory. A native binding MAY use pointers only within one call and one validated address domain; pointers MUST NOT be retained past the documented lease, sent in DATA, serialized, or used to address another actor/tenant. Host-side frame copies or validated leases MUST preserve bounds and ownership.

The ABI MUST define fixed-width integer and byte semantics, UTF-8 validity, field presence, enum/variant identity, null/Option representation, Result/error representation, map ordering policy where observable, and schema evolution rules. Host and guest MUST reject malformed, over-budget, ambiguous, unsupported, or trailing data according to the selected strict codec profile. Codec selection follows [Actor DATA codec selection v1](actor-data-codec-selection-v1.md) and [codec policy v1](actor-data-codec-policy-v1.md); this document does not silently change existing wire versions.

**Never cross the guest boundary as DATA:** raw pointers, host object references, closures, callbacks, exception objects, runtime/scheduler/mailbox internals, allocator/GC handles, supervisor authority, CONTROL messages, capability objects, or mutable aliases into another actor's heap. An opaque handle is not a serializable value and conveys only the narrowly scoped rights checked by the host.

## 5. Host imports / actor services

A guest binding MAY expose the following capability-checked services, only when granted by the immutable host policy:

- send bounded DATA to an authorized logical target, returning typed admission result;
- correlated request/reply and completion wait, with explicit deadlines/cancellation and distinct admission vs settlement;
- read actor-local immutable identity/config metadata that does not reveal authority-bearing host internals;
- monotonic clock/timer registration and cancellation;
- bounded structured logging, metrics and tracing with redaction;
- access to explicitly granted storage, network, environment, or other host capabilities through separate typed APIs.

Every operation MUST authenticate the caller's live actor incarnation, tenant/domain, capability, endpoint/schema, and current generation at the actual side-effect boundary. Check authority both when resolving a target and again when admitting the send or performing I/O. Revocation, stale generation, closed mailbox, quota exhaustion, cancellation, and invalid frame return typed errors; they MUST NOT silently succeed or panic by default.

Host services MUST NOT invoke guest callbacks while holding runtime, mailbox, supervisor, registry, allocator, or capability locks. No guest operation may forge or directly publish on the privileged CONTROL lane. Supervisor failure, restart, shutdown, and revocation notices are runtime-authenticated and delivered through the separate bounded CONTROL contract.

## 6. Send, receive, and completion semantics

A successful send result means **exactly one bounded mailbox admission** at its linearization point, with payload ownership/credits transferred exactly once. It does not mean the receiver started, processed, persisted, or replied to the message.

A rejected send MUST have no partial publication or ownership transfer and MUST return a typed outcome such as:

- MailboxFull / ByteBudgetExceeded;
- MailboxClosed / ActorStopped;
- StaleIncarnation / StaleCodeGeneration;
- InvalidPayload / SchemaMismatch;
- PermissionDenied / CapabilityRevoked;
- Cancelled / DeadlineExceeded;
- ResourceExhausted / UnsupportedOperation.

Names are target-independent stable error IDs; SDKs may map them to idiomatic error types. No exception-string parsing is permitted to infer admission status. Ack, reply, completion, durable commit, and supervisor settlement are distinct receipts with distinct authority. Retries after an indeterminate outcome require explicit reconciliation/idempotency policy; the ABI MUST NOT promise exactly-once effects merely because it deduplicates message IDs.

Receive ordering, DATA vs CONTROL priority, reentrancy, mailbox bounds, and stop/drain behavior follow the core actor chapters. A guest cannot dequeue or bypass the host mailbox directly.

## 7. Suspension, cancellation, and hibernation

Language-native async/futures/coroutines are implementation details. The guest ABI MUST represent suspension as a runtime-owned invocation state, not as a guest-controlled OS thread or untracked callback.

A receive may complete, fail, yield, or suspend on a declared host event. Suspension records are bound to actor identity, incarnation, code generation, invocation ID, wait reason, deadline, cancellation scope, and bounded continuation/state roots. Resume is valid only for the matching live record. Stale, duplicate, cross-tenant, or forged resumes fail closed.

The runtime releases the carrier while a guest is suspended unless a declared blocking profile is admitted. Blocking calls use separately bounded executor/carrier admission; a guest MUST NOT create unbounded host threads. Cancellation is cooperative at specified safepoints, with bounded cleanup and exactly-once resource retirement. Force termination is available only through a stronger, verified isolation/revocation profile.

**Actor hibernation is distinct from invocation suspension.** Hibernation requires a quiescent actor with no active invocation, live borrowed host memory, pending untracked callback, or non-restorable I/O operation. The actor's snapshot is versioned, bounded, deterministic under its declared profile, and contains only actor-owned portable state—not pointers, carrier stacks, runtime handles, capabilities, or authority. On restore, the host remints identity-bound handles and revalidates permissions; the guest may not restore authority from bytes. If stack/continuation capture is supported, it is a separate declared and verified capability, never implied by snapshot support.

## 8. Memory, ownership, and isolation

- Each actor incarnation owns a private logical heap/allocation domain and logical stack accounting, even when the host shares physical memory or carriers.
- Guest references are valid only within their owner, live generation, and validated lease. Dereference and transfer paths MUST enforce owner/generation bounds at runtime where the compiler cannot prove them.
- Cross-actor transfer is by validated immutable sharing, deep copy, or explicit ownership transfer of a Sendable value. No arbitrary pointer/reference transport and no shared mutable guest heap by default.
- Every allocation, frame, decode expansion, mailbox, stack, continuation, timer, I/O request, snapshot and cleanup path is charged to bounded actor/tenant/runtime budgets. Reservation precedes allocation or publication; failed/cancelled operations release exactly once after physical work stops.
- Heap arena, WASM linear memory, CLR/JVM heap, native allocation, and GC strategy are backend mechanisms—not interchangeable proof of isolation or equivalent resource accounting.
- An actor heap is not a hostile-tenant sandbox. Untrusted guest code requires a verified TenantVM/isolate, process, WASM sandbox, or equivalent enforcement. A source language's memory safety, runtime exception, or per-actor allocator alone does not contain arbitrary host faults.
- Guest exceptions/traps are converted to bounded typed failure records. Mutable host exception graphs and pointers never enter DATA or supervisor CONTROL.

## 9. Restart, upgrade, and physical retirement

A restart creates a fresh actor incarnation and private memory/stack domain; stale refs, permits, invocations, callbacks, replies, timers, I/O completions and snapshot handles MUST be fenced. The supervisor/runtime retains queued-message and stored-state behavior defined by chapters 05 and 18; this ABI does not invent a retry rule.

A hot code upgrade is a different operation: it preserves logical identity only under chapter 27's drain, code-generation fence, state-schema compatibility/migration, atomic publication, and rollback rules. No guest callback from generation N may execute against generation N+1 state/code.

Physical retirement is complete only after all guest invocations, continuations, callbacks, borrows, memory leases, I/O work, decode reservations, and cleanup have quiesced or been safely revoked by the declared isolation profile. A timeout is not proof of retirement. Quarantined resources remain charged and cannot be reused or reported free.

## 10. Binding profiles and portability

A binding MUST publish a profile-specific capability matrix and conformance receipts. Examples of possible mappings (not implementation claims):

- WASM Component Model/WIT: interface description and component linking; Atto semantics remain in this contract. WIT alone does not enforce actor ownership, mailbox admission, quotas, or supervisor authority.
- JVM/Graal: Java interface or polyglot guest adapters; host object interop is restricted to explicit capability wrappers, never arbitrary host access for untrusted guests.
- .NET CLR: C#/F#/VB.NET SDKs and managed guest assembly binding; CLR types/exceptions/tasks do not cross the ABI directly.
- Native C ABI: stable exported functions and bounded buffers/opaque handles; requires separately verified fault/isolation containment for untrusted guests.

Every profile MUST distinguish implemented, unsupported, and not executed features. Unsupported lifecycle/snapshot/suspension or isolation capabilities MUST be rejected before deployment/admission, not emulated with weaker guarantees. A profile may provide a strict subset only if the actor artifact explicitly declares that subset and the application accepts it.

## 11. Conformance and security gates

The shared conformance suite MUST cover at minimum:

1. descriptor version/digest/schema/permission rejection and unknown-field behavior;
2. successful create/start/readiness and no publication before start succeeds;
3. independent instances, actor identity and generation isolation;
4. DATA send success = one admission; full/closed/stale/denied send = no publication and no ownership transfer;
5. malformed, oversized, deeply nested, invalid UTF-8, offset overflow, duplicate-field, and decode-fuel exhaustion cases;
6. cross-actor pointer/reference/host-object and CONTROL forgery rejection;
7. receive ordering, serial/concurrent admission, reentrancy and state-loan/suspension restrictions;
8. suspension/resume token fencing, duplicate/stale resume, deadline and cancellation cleanup;
9. snapshot/restore state compatibility, bounded memory, no authority restoration, and unsupported capture rejection;
10. restart, queued mail policy, stale reply/timer/callback rejection and physical retirement;
11. hot upgrade drain, generation separation, migration success/failure and rollback;
12. resource exhaustion, tenant isolation, guest trap/stack exhaustion and unrelated actor survival;
13. differential results across Atto-native and foreign-language SDK implementations for the same exact fixture bytes and declared profile.

Negative cases MUST fail at the specified admission or runtime phase and MUST NOT emit a deployable artifact when the rule is statically decidable. Guest tests require actual compile-and-run receipts pinned to source/spec/compiler/runtime/toolchain/target/artifact digests and executed steps. Host-only models, parser-only checks, source inspection, zero-step CI and examples are NOT_EXECUTED evidence.

## 12. Rollout

1. Ratify this contract and stable error/schema identifiers; resolve conflicts with existing chapters by explicit amendment.
2. Define the canonical frame/schema and a WIT projection as a binding—not as a second semantic source.
3. Implement a host reference harness and adversarial fixture corpus in atto-platform-conformance.
4. Add one WASM guest binding first, then JVM/Graal and CLR adapters; preserve native trusted-plugin support as a separately gated profile.
5. Publish language SDKs only after real guest conformance and isolation review. Keep each backend's support manifest truthful and independently evidenced.

No implementation, language support, guest security, actor hibernation, or cross-backend parity is certified by this design document alone.
