# Owner lease lifecycle contract v1

**Status:** Candidate shared conformance contract  
**Machine-readable contract:** `contracts/v1/owner-lease-lifecycle-v1.json`

This contract standardizes the observable semantics of owner-backed storage leases across AttoLang compiler backends. It separates execution-domain identity, execution-scope identity, owner generation and lease-token identity; these identity domains must not be conflated.

## Required lifecycle

`ACTIVE → RETIRING → RETIRED`

Retirement first prevents new execution scopes and new guest ABI acquisitions. Existing scopes must finish their current work and release every registry-managed lease. Final retirement is permitted only after scopes, registry leases and direct owner reader/writer counts are all quiescent. There is no forced reclamation of live leases.

## Required lease rules

A lease is bound to its owner handle and generation, execution domain, exact execution-scope token and acquiring thread. Release is single-use and must occur through that exact scope. Nested scopes for the same actor do not inherit the parent's lease authority. A scope cannot exit while it still owns registry-managed lease tokens.

Guest code must use the runtime registry ABI. Direct owner lease issuance is a trusted-host primitive and must not be exposed as a guest capability. An owner may be unregistered with tracked leases outstanding only when the owner can atomically close new admission while preserving the already tracked leases; any untracked direct lease blocks unregister.

## Cross-backend adoption

LLVM, Rust, Cranelift, Wasm/Wasmtime, Java, .NET, Forge and JS adapters should consume the same vectors. A backend may use different physical representations and synchronization primitives, but must preserve the same authorization, failure-atomicity, exclusion and reclamation behavior.

## Evidence boundary

Passing the shared vectors is necessary but does not prove production scheduler integration, generated-code pointer non-escape, unbounded liveness or memory-model correctness. Each backend must report exact-head executed receipts separately from static checks, host reference models and queued/no-step workflows.

## Additional freshness and thread-affinity vectors

The candidate vectors require stale-token replacement isolation, cross-registry identity separation, concurrent identity exhaustion without wrap, and rejection of safe execution-scope transfer to another thread. A compile-time rejection is acceptable for thread transfer if the negative control fails for the intended thread-affinity reason. A bounded counter fixture must not reset a production global issuer. These are contract requirements, not claims of executed backend support.

## Multi-owner retirement atomicity

A later pinned owner must never cause a failed retirement to close or unregister earlier owners. The backend must preflight all owners while excluding new direct leases, then commit closure as one retirement transition. A successful retry after every pin is released closes all owners. The shared vector does not prescribe lock acquisition or synchronization implementation.

## Reclamation after quiescence

A successful final retirement releases target-domain owner registrations and their backing allocations, not just logical access authority. A backend may retain compact identity tombstones. Allocator capacity or RSS behavior is outside this contract. A repeated-retirement regression should check owner registrations and backing lifetime independently of process RSS.

## Cancellation and request recovery (candidate extensions)

Cancellation blocks new lease admissions but does not revoke live pins. Scope exit and final retirement still require quiescence. Host inputs must be checked before narrowing into guest identities. An atomic publication protocol must never expose a partial lifecycle transition after worker death. Where request receipts are supported, an exact retry of a committed request returns its recorded outcome without applying the effect again; bind caller, epoch, sequence and complete command. Durable logical state and receipts must share a transaction. Historical receipts are not authority to resurrect process-local pointers. These are candidate conformance requirements, not claims of existing production backend support. Restart-epoch fencing is a newly specified requirement and still needs independent implementation qualification.

## Exact-scope cancellation signals

A trusted cancellation signal may cross carrier boundaries without transferring any memory capability. The signal is bound to the exact issued scope and is monotonic. Once that scope ends, its old signal cannot affect a replacement scope. A scope's existing pins remain live until authorized cleanup; no new admission follows the cancellation linearization point. The .NET and Cranelift draft implementations are host-side candidates; production scheduler/guest integration and executed backend qualification remain separate gates.

## Terminal scope exit and signal races

Cancellation and exit must not reopen an exited scope. An old signal can succeed only before its exact scope's terminal exit, and must not affect a replacement. A cancelled parent authority cannot admit a new nested scope. Already-admitted child scopes require a separately specified cancellation propagation policy; no implicit forced revocation is allowed. The LLVM host signal primitive was independently compiled and tested under GCC and Clang ASan/UBSan; the integrated owner ABI and generated guest require separate execution receipts.

## Cooperative turn cancellation versus incarnation STOP

A turn-local cancellation signal denies subsequent admission but does not implicitly stop the actor incarnation or invalidate its existing authorized cleanup. A later turn has independent cancellation authority. A stronger incarnation STOP may revoke access and queued work, but must still defer backing reclamation until physical quiescence. These distinct operations must not be conflated. Forge's signal primitive has local GCC and Clang ASan/UBSan execution evidence; integrated actor-host and guest execution remain separate gates.

## Queue authority and invocation fault quiescence

Numerically equal generations and tickets in distinct registries do not establish authority. Bind tickets to a non-reusing process-local queue identity, and reject stale/foreign claim, cancellation and completion without mutation. A failed invocation seals admission; it cannot erase claimed host work or substitute a trap for an external completion receipt. Reclaim only after the entire obligation inventory is drained. This does not specify durable cross-process ticket authentication or asynchronous interruption of a running guest.

## Structured cancellation and physical completion

An atomic subtree cancellation fences new descendant admissions without consuming existing pins. A racing child either enters before cancellation and is included in the cancelled inventory, or is denied. Parent exit requires all children and local pins to drain. The reference uses a serialized host gate; scheduler propagation latency and implementation refinement are not established. Claimed external work cannot be completed by a ticket or guest trap alone: the trusted broker must establish physical completion. Wasmtime's synchronous host cleanup draft assumes that evidence at the caller boundary; its smoke uses synthetic host work, not live external I/O.

## Task ledger receipt issuer isolation

Logical wake and cleanup receipts bind the issuing ledger, not merely actor incarnation, task number and generation or ordinal. Process-local issuer exhaustion must not wrap. Authentication of the actual physical carrier and completion remains a scheduler responsibility. Ordered subtree traversal may exploit strictly increasing child identities and the invariant that parents cannot retire before children; this is not a scheduler latency guarantee. The Rust host candidate requires executed current-head qualification.

## Bounded cancellation scratch

For bounded host ledgers requiring allocation-free cancellation, the ordered traversal may use a fixed-capacity scratch prefix, sized to the maximum admitted task count. Compute descendant membership independently of pre-existing cancellation marks and complete inventory before publishing the marks. The Rust candidate uses 1,024 64-bit task IDs (8 KiB stack scratch); this is a host implementation choice, not a universal stack budget or measured latency guarantee. The equivalent independent C++ traversal was executed under GCC and Clang ASan/UBSan; Rust execution remains required.

## Constant-size cancellation cursor

For bounded ordered ledgers, a cursor and transient per-entry marker can replace the task-count-sized stack array. Overwrite markers in parent-before-child order, publish only after collection, then clear all transient markers. Existing cancellation is monotonic but is not a membership oracle. This uses exclusive host ownership and adds one Boolean field per record; layout padding and actual compiled stack usage require measurement. The C++ independent reference passed locally; Rust and generated guests remain unqualified.

## Inherited lexical admission cancellation

An existing child must observe cancellation or exit of a lexical ancestor when admitting new work. An immutable retained signal chain with monotonic phases permits successful sequential scans to linearize at the first load. A failed scan denies admission conservatively. Existing leases remain independent cleanup obligations. The LLVM candidate caps lexical nesting at 64, a candidate host policy requiring compatibility review, not a universal language limit. The signal primitive was tested locally under GCC and Clang ASan/UBSan; the complete owner ABI and generated guest still require execution.

## Explicit lexical dispatch and borrowed child scopes

Cancellation inheritance is explicit for nested synchronous host dispatch, not implicit for unrelated mailbox messages. Validate parent authority/carrier and signal admission before consuming child DATA; a denied parent or signal-allocation failure must leave the mailbox untouched. Existing admitted child work can clean up, and ordinary dispatch retains independent authority. The Forge candidate uses a 64-level host cap and tested native signal primitive; integrated dispatch tests remain unexecuted. Cranelift's candidate reborrows owner storage exclusively, uses monotonic ancestor phases, and terminalizes signals on normal drop; its Rust and compile-fail tests remain unexecuted. Forgetting a scope is not proof of physical completion, and process-local signals do not establish distributed or scheduler authority. STOP propagation is a separate policy.

## Cancellation subscription retirement

Cancellation links are not ownership edges. Admit both endpoints atomically; a retired endpoint denies admission. Close and delivery compete for one exact terminal transition, which removes both endpoint memberships and the retained callback capture before any callback invocation outside the graph gate. Cancellation notification does not discharge physical child or external work obligations. The Java candidate was exercised against its exact runtime source using OpenJDK 21 virtual threads; compiler-backed guest and full runtime qualification are separate gates.

## Lexical child physical-turn reservation

Explicit child admission reserves one exact obligation on the authenticated parent carrier before entering a distinct arena. Failed entry rolls back the reservation. Parent physical exit is denied while child reservations or turns remain outstanding. Return the child obligation only after its physical exit, separately from external pins which can survive that exit and prevent child-arena reclamation. Cancellation seals descendant admissions but does not return obligations. The .NET candidate uses a retained signal-only ancestor chain and a proposed depth cap of 64; it remains uncompiled locally and requires CLR and NativeAOT qualification. The abstract model does not establish the implementation's lock or memory-model refinement.
