# Actor ownership, incremental compilation and supervisor upgrades

**Draft for review · 2026-12-28 · No backend qualification or measured speedup**

An actor should be able to change how it stores a payment without making every sender recheck its borrows. The compiler can achieve this when it proves that private borrows stop at the sending heap and the receiver can establish its entry conditions from the message contract alone.

This proposal extends the [incremental build contract](incremental-compilation-unit-boundaries-v1.md). [Chapter 13](../spec/13-supervisor-hierarchies.md), [chapter 27](../spec/27-actor-heaps-stacks-and-hot-upgrade.md) and the [deployment API](../architecture/actor-deployment-api-v1.md) remain authoritative. Replacing executable policy for a non-actor supervisor requires amending the actor-only rule in chapter 27 §3.0. Until adopted, reject that operation. Examples describe semantics and leave grammar open.

## 1. Three compilation boundaries

| Boundary | What identifies it | What can be reused |
|---|---|---|
| Package | Verified package instance, lock and imports | Dependency artifacts and their verified receipts |
| Namespace inside a package | Package instance, scope mode, exact scope key and verified membership | Resolution, visibility and declaration results |
| Actor implementation | Resolved nominal definition, applicable specialization and dependency closure | Local ownership proofs, handler results and compatible AOT images |

These dimensions overlap. An actor can call a library in another package and receive messages from another namespace. Namespace membership changes must rerun affected resolution even if no actor body changed. A supervision tree describes live instances and authority. It does not determine compilation order.

Cache function, method, routine and handler queries inside these units when their dependencies are known. A million live instances of one compatible implementation can share its code. Each incarnation still owns a separate heap. Mutually messaging actors can check bodies in parallel once their protocol declarations resolve. Resolve genuinely cyclic declaration dependencies together.

## 2. Where a borrow stops

**B1 — Confinement.** An ordinary borrow into a private actor heap must never become dereferenceable by a different incarnation. Apply this recursively to aggregates, generic payloads, closures, callbacks, interior pointers, foreign handles and generated adapters. Reject unverifiable paths. Even SHARED execution does not grant heap access. A numeric offset can travel as data but conveys no authority to dereference the source heap.

**B2 — Sender.** For an ordinary message, verify the target protocol, effects, authority, ownership mode and outgoing value against the published contract. The sender must be checkable without inspecting the receiver's private implementation. A direct helper call within a heap retains normal borrow obligations, even if named `receive`.

**B3 — Transport.** Match the sender's postcondition to the receiver's precondition. Prove representation validity, allocator lifetime, handoff and cancellation behavior for the chosen transport. The runtime checks dynamic facts such as incarnation, capability validity and whether acceptance won a race with cancellation.

**B4 — Receiver.** At admitted delivery, initialize ownership MIR with the facts guaranteed by the selected mode. Check the body independently. Never infer unique ownership merely from entry through a mailbox.

### Worked example

OrderProcessor borrows its cached order and builds a PaymentRequest containing an amount and a note. PaymentProcessor receives the request and stores the note.

| Sender choice | Sender after send | Receiver at entry |
|---|---|---|
| Borrow the order's note directly | Reject the send, even for a serial receiver | No entry |
| Deep-copy the note with `copy!!` into an independent payload | May keep and mutate the original after copying | Owns the independent value after delivery |
| Move an eligible detached buffer | Cannot use it during handoff or after acceptance | Exclusive access after committed acceptance |
| Share a frozen external buffer | No writer while readers remain | Read access for the granted lifetime |
| Send an actor reference | Retains only rights allowed by the handle contract | May invoke permitted operations, cannot inspect the target heap |

A shallow `copy!` creates readable views. It cannot make a private heap allocation shareable by itself. Encoding into bytes and decoding into fresh storage also works when the codec validates the payload and reconstructs no private aliases.

For a move, track sender-owned → in transit → receiver-owned. On definite rejection return ownership once or retire the resource according to the contract. A timeout alone proves neither rejection nor acceptance. Resolve unknown outcomes by transfer identity. Keep backing storage valid across sender death. Fence stale receivers and ensure exactly one settlement even after retries or recovery.

Apply the same admission discipline to replies, initialization, supervisor CONTROL notices, host ingress, restore, migration and upgrade. Each has its own schema and authority checks. An ordinary supervisor has no actor heap. Its CONTROL interface still cannot expose private child borrows.

## 3. Thread safety and actor transfer are separate questions

Rust [Send and Sync](https://doc.rust-lang.org/nomicon/send-and-sync.html) describe moving values between threads and sharing references across threads. A synchronized object may still point into a private heap. A thread-confined object can produce an independent wire value while remaining on its original thread.

| Proposed compiler question | Evidence |
|---|---|
| Can a worker move or share this value? | Thread affinity, destruction constraints, synchronization and aliasing |
| Can a message carry it? | Admitted move, independent copy, encoding, external share or capability |
| Can it survive a checkpoint or migration? | Stable schema, ownership settlement and resource rebinding |
| Can it survive replacement? | Compatibility with a specific generation transition |

Keep these facts separate in typed HIR and ownership MIR. Names such as ActorLocal, ActorMove, ActorCopy, ActorShare and WireSafe are descriptive. No public trait or blanket conversion from Send + Sync is implied.

Ordinary actors and supervisor-actors allow concurrent application invocations by default. Explicit serial execution limits admission. Neither implies physical worker affinity. Verify overlapping field access, suspension, wake, cancellation, callback escape and destruction inside the actor. Serialized CONTROL decisions must also coordinate with DATA access to any common state. Preserve explicit execution and effect information on every callable.

## 4. What to invalidate

Record separate fingerprints for protocol direction and message layout, ownership modes, effects and invocation counts, capabilities, supervision, state schema, ABI, private implementation, dependency closure, proof assumptions and toolchain/target/profile. Record which facets each query actually reads. Bind proof receipts to exact verified inputs and revalidate provenance before reuse.

| Edit | Required response |
|---|---|
| Change PaymentProcessor's private cache algorithm | Recheck affected bodies and rebuild affected image. Reuse unrelated sender ownership proofs |
| Change a private persisted field | Also revalidate state layout and migration. An unchanged message schema alone cannot authorize deployment |
| Change note from copied to moved | Recheck producers, post-send uses, adapters and receive assumptions even if bytes match |
| Add suspension or change callback cardinality | Recheck affected callers, live borrows and cancellation paths |
| Change a restart strategy | Revalidate policy and affected CONTROL contracts. Preserve child proofs with unchanged inputs |
| Change an inlined helper, specialization, shared binding or ABI | Follow actual dependent code and proof edges across actor boundaries |
| Add a namespace participant | Recompute affected resolution and propagate changed results |

When dependencies are incomplete, widen invalidation. Never infer reuse solely from a stable actor name or protocol hash. A changed package may require fresh admission or a new receipt even when local analysis results are reusable. Full AOT linking may still be required on static targets. Independently loadable images can avoid application-wide relinking on qualified targets.

The optimization goal is zero unrelated ownership rechecks for a private edit with proven unchanged dependencies. Correctness requires clean-build equivalence for diagnostics, admission, ABI, provenance and guest behavior.

## 5. Atto Director API

| Form | Application state | Management state | Proposed replacement unit |
|---|---|---|---|
| Actor | Private heap and DATA inbox | No inherent supervision authority | Actor image |
| Ordinary supervisor | No actor heap or DATA inbox | Runtime registry and CONTROL lane | Bounded policy only, pending scope amendment |
| Supervisor-actor | Private heap and optional DATA inbox | Same runtime registry and CONTROL lane | Coordinated actor and policy generation |

Retain `define supervisor`. Candidate spellings are `define supervisor actor` and `define serial supervisor actor`. These require a grammar decision. An ActorRef never converts into a SupervisorRef. The runtime mints generation-bound management references. Only the authorized parent or trusted root may replace a supervisor.

### Candidate method families

| Operations | Contract |
|---|---|
| spawn_actor, spawn_supervisor, spawn_supervisor_actor | Establish a bounded direct-child relation and return a typed handle |
| start, stop, restart, terminate | Distinguish graceful stop, forced termination and fresh incarnation |
| pause, resume, drain | Control admission separately from completion of outstanding work |
| children, status, health, statistics, usage | Return scoped snapshots without exposing heap references |
| watch, subscribe, trace | Bound subscriptions and specify overflow behavior |
| retry, escalate, quarantine | Record the failure identity and consume the applicable restart budget once |
| set_strategy, replace_policy, restart_budget | Validate policy changes against parent limits and existing history |
| set_budget, set_limits | Preserve ancestor limits and account for reservations during staging |
| stage, validate, upgrade, rollback | Bind a validated plan to exact image, target, generation and authority |
| checkpoint, restore, hibernate, migrate, relocate, rebalance | Require compatible state, resource settlement and fenced ownership |

Do not expose free-standing attach or detach operations. Chapter 13 fixes the parent relationship. Live reparenting would require a separate amendment with cycle prevention and atomic authority transfer.

Support one-for-one, one-for-all and rest-for-one policies. For rest-for-one retain stable child start order. Candidate extensions include dependency-directed restart with explicit cycle handling, quarantine, escalation and verified custom policies. Define restart intensity, time window, bounded backoff and exhaustion behavior independently of strategy. A replacement must carry forward consumed attempts and pending deadlines.

### Example management flow

Illustrative calls inside an authorized suspending management routine. Each step must handle rejection before proceeding.

~~~atto
let candidate = await director.stage(PaymentsManagerV2);
let plan = await director.validate(payments_manager, candidate);
let result = await director.upgrade(
    payments_manager, plan,
    preserve_children: true,
    timeout: 10s
);
~~~

A successful commit returns the new management generation and an authorized way to obtain a fresh handle. Repeated requests with the same operation ID and inputs resolve to the recorded outcome. Reject changed inputs under an existing ID. An unknown outcome requires status lookup before retrying a competing operation.

## 6. Replacement while children keep running

1. **Stage.** Verify the AOT image, dependency closure, authority ceiling, ABI, supported predecessor, migration and memory reservations. Keep process-wide bindings pinned.
2. **Validate.** Check existing children, queued protocols and supervision obligations. Bind the plan to the observed registry revision. Revalidate or abort if assumptions change before publication.
3. **Quiesce.** Close admission to old policy decisions. For a supervisor-actor also gate affected DATA execution. Drain or safely cancel active and suspended invocations. Continue recording child failures on the runtime CONTROL lane. Reserve capacity or abort safely before overflow.
4. **Prepare.** Migrate candidate state in isolation without external effects. Preserve identity, registry, mailbox order, pending lifecycle operations, failure history, backoff timers, subscriptions, reservations and durable operation records. Never rerun child creation as an upgrade hook.
5. **Publish.** Atomically compare the expected generation and registry revision, install the selected policy and compatible actor state together, and fence old management authority. Same-incarnation upgrades preserve ActorRef. Restart changes incarnation.
6. **Resume.** Deliver buffered notices in recorded order. Deduplicate lifecycle decisions using event and operation identities. Continue or reconcile already-issued effects before issuing another restart.
7. **Retire.** Keep old code and storage pinned until frames, wakes, callbacks, destructors and foreign work can no longer reach them. Follow the [incarnation retirement proposal](actor-incarnation-retirement-v1.md).

Before publication, abort restores admission to the old generation and drains recorded events through it. After publication, recover the committed generation or perform a new validated transition with a compatible reverse migration. Durable deployments must recover the decision from a durable record. Never assume a timeout undoes an external effect.

**Failure example.** A child fails while policy 7 is draining. The runtime records event 52. If publication succeeds, policy 8 handles the pending event. If preparation aborts, policy 7 handles it. If a restart was already issued, reconcile that operation before consuming another attempt. A delayed command from generation 7 after publication must fail.

## 7. Acceptance tests and performance experiment

All cases below are proposed and unexecuted.

| Case | Expected evidence |
|---|---|
| Private borrow hidden in a closure or nested record | Compile-time rejection across heaps, including serial and SHARED actors |
| Two concurrent handlers write the same field without protection | Rejection despite heap isolation |
| Sender dies during a move, receiver restarts, acceptance is retried | One settlement, no stale owner, no premature free |
| Same wire layout with a different ownership mode | Incremental and clean builds both diagnose invalid post-send use |
| Private edit among 1,000 independent actor types | Trace reports no unrelated ownership rechecks with a valid warm cache |
| Shared generic body changes | Every dependent specialization refreshed |
| Child failure before, during and after publication | No lost notice, duplicate restart, budget reset or orphan |
| Stale plan, capability expansion or incompatible state | Rejection without publishing candidate state |
| Crash on either side of durable commit, late callback into old code | One active generation and no early code reclamation |

Start with ownership MIR and query tracing in the reference compiler. Run positive and negative guest fixtures across AOT backends, with concurrent and serial actors on single-worker and multi-worker profiles. Qualify deployment separately from compilation. Extend recovery tests to migration and Atto Fabric after local generation fencing passes.

**Hypothesis.** Actor contracts can reduce the amount of work needed after private edits. Rust already has [incremental queries](https://rustc-dev-guide.rust-lang.org/queries/incremental-compilation-in-detail.html) and local analysis. Separate heaps alone establish no speed advantage.

Compare identical Atto workloads with actor-level reuse enabled and disabled. Separately compare equivalent modular Rust programs with matching messaging semantics, optimization, target, hardware, worker counts and cache conditions. Vary actor type count, protocol fan-out and shared generics. Separate clean, warm no-op, private edit, protocol edit and policy edit runs. Check every incremental result against a clean build.

Report median and p95 latency, peak memory, query counts, proof reuse, code generation and linking separately. Measure edit-to-diagnostic, edit-to-AOT-image and edit-to-running independently. Report drain time separately and in total replacement latency. A faster reload alone does not demonstrate faster compilation.
