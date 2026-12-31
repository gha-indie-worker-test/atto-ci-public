# 05 — Actors, Sealed State, Messaging and Supervision

**Status: DRAFT; TARGET unless evidence is explicitly linked.**

## Actor identity

An actor is a **special nominal class** with identity, runtime-owned inbox, lifecycle, supervisor, and actor-local persistent allocation domain. Each actor owns a guest heap/allocation arena and logical stack domain; this does not require a dedicated OS thread, separate host address space, or OS process. A normal class cannot become an actor via an unapproved cast or inheritance trick.

```atto
define actor Counter as
  state {
    let int count: 0
  }

  receive(ActorMail<Increment> message) -> void ::
    self.handle_state(critical-write |s| -> {
      s.count = s.count + message.value.amount
    })
  end

  read_count() -> int ::
    return self.handle_state(critical-read |s| -> s.count)
  end
end

val counter = spawn Counter()
val admitted = counter.send(Increment(1))
```

**`receive` takes exactly one `ActorMail<T>`.** `T` is the message type, and `message.value` is the message that was sent. `receive(Increment message)`, or any other parameter type, MUST be rejected at compile time; a compiler MUST NOT wrap or unwrap it silently. Senders still pass the bare message, as in `counter.send(Increment(1))`.

This is the intended **sealed-state target**, not proof that the displayed `state {}` and `handle_state` lowering execute on every backend. API casing/signatures are fixed only after a conformance amendment.

A durable actor opts in explicitly using `define durable actor Counter as ... state {} ... end`. The state container remains actor-private and mutable; the `durable` modifier adds a supervisor-selected storage adapter, fenced activation, durable inbox/state/outbox turn commits and commit-before-successful-reply semantics. See [chapter 22 — Durable actors and storage adapters](22-persistent-actors-and-storage.md). The separate `define persistent actor` form supplies its own storage hooks; see [actor persistence v1](../language/actor-persistence-v1.md).

**Who may call an actor method (TARGET, S-57).** A method such as `read_count()` above runs only **inside one of the same actor's own turns** (from `receive`, a lifecycle hook or another method already running in that turn). An `ActorRef` exposes no synchronous method calls: `counter.read_count()` from another actor, a Task or top-level code MUST be rejected at compile time. Code outside the actor interacts only through admitted messages (`send` and typed request/reply). A direct call would run guest code on the caller's carrier, outside the mailbox's serialization, and break the one-turn-at-a-time rule.

## State confinement

At most one effective persistent guest state schema belongs to one actor. Direct reads/writes of actor state outside compiler-validated scoped callbacks (`handle_state(critical-read|write ...)` or equivalent admitted lexically scoped `using`) MUST fail compilation. The intrinsic is sealed; code cannot override it or forge an actor-state pointer. The restriction applies even inside `receive`, `on_start` and actor methods; separately checked construction-time initialization remains permitted.

- **critical-read:** immutable ephemeral loan; concurrent readers may be admitted if the actor/profile supports them.
- **critical-write:** exclusive mutation; any writer excludes conflicting readers/writers.
- No state loan may escape its callback, be serialized, be captured by a child task, or cross a suspension without an explicit proven and runtime-enforced safe exception.
- Ordinary actors permit bounded reentrant DATA receives by default, including when another receive is suspended. `define serial actor Name as ... end` admits at most one live receive across suspension, until retirement. Independently invoked non-`receive` receiver methods remain concurrent and do not consume the DATA receive permit. Concurrent admission never permits conflicting state access: compatible `critical-read` loans may overlap, while `critical-write` excludes readers and writers of the same protected region. Backend scheduling capacity does not replace these proofs.
- Serial actors retain the same sealed-state and borrow rules; serialization is not permission to leak mutable references into tasks, pipes, singletons or other actors. See the [concurrency and shared-memory amendment](22-concurrency-and-shared-ownership.md) for migration and execution gates.

## Mailboxes and sends

An actor has a bounded DATA inbox. Sending has a **linearization point**: either an owned message is admitted exactly once (with quota/ownership obligations transferred) or the send fails without partial publication. Admission checks type, identity, incarnation, authority, closure state and queue count/byte limits.

Canonical synchronous mailbox admission `send(message)` returns `Result<Ack, SendError>`; explicitly asynchronous admission may return `Future<Result<Ack, SendError>>`. Ack proves admission at the bounded mailbox linearization point, not processing, durability or completion. Void profiles are transitional and not portable typed-send parity. Rejected admission returns a typed error without implicit panic. Match the result with `on Ok(ack)` and `on Err(err)` arms. `get_done()` is an explicit completion barrier, not an implicit send acknowledgement.

The admission Ack is not authority to access other actors or tenants. This example is a target, not an execution receipt:

```atto
val result = worker.send(42);
do match result over
  on Ok(ack) -> { mark_admitted(ack); }
  on Err(err) -> { handle_send_error(err); }
end
```

Conflicting state loans obey the state confinement rules during receives. Messages may be rejected due to full/closed inbox, stale actor generation, invalid payload, cancelled sender or missing authority. No backend may silently drop a message while returning success.

## Lifecycle

Conceptual lifecycle: allocate identity and quotas → initialize owned state → run reserved `on_start()` → publish ready → receive DATA/control-admitted turns → stop/cancel/fail → run finalization/`tear_down()` → physically retire owned resources → settle `done`. Construction must not implicitly inject a user message into `receive`.

`stop` is graceful, `cancel` is structured, and force termination requires an explicitly stronger isolation/revocation capability. Closing admission prevents new DATA turns, while already-admitted ownership and pending outputs still require deterministic handling. Hot replacement fences old generations and stale handles.

## Supervisor and CONTROL

Panic and unhandled exceptional control are surfaced via a **separate bounded, authenticated CONTROL path**, not routed through the user DATA FIFO. An actor cannot intercept its own panic. Supervisor notices contain actor ID, parent/supervisor identity, failure kind, generation and bounded diagnostic data — **never** a mutable host exception/pointer graph.

The supervisor decides whether to restart, stop, escalate or cancel children under a declared policy. A supervisor may own actor children **and** supervisor children: only the direct parent receives authenticated child failure CONTROL, and restarting a child supervisor replaces its entire fenced subtree. One actor has exactly one controlling supervisor even if it joins multiple groups. See [hierarchical supervisor contract](13-supervisor-hierarchies.md). CONTROL delivery must be possible when DATA is full, without unbounded priority starvation or running supervisor guest code inline inside the failing actor's carrier. Host-fatal process corruption is outside any supervisor recovery guarantee.

A failed actor is restarted from stored state by default, and its unstarted mail carries over. See [runtime guarantees](18-runtime-guarantees.md).

## Kinds, groups and typed actor pipes

Shared, private/isolated and untrusted kinds select capacity, transport and policy, not a second object model. One actor may join multiple `ActorGroup` instances using authorized membership capabilities; group lifecycle cannot steal owned state. HTTP/TCP/WS actor shorthand and `extends ChildProcManager` style libraries are target desugarings over the base actor model. `serial http actor` requests serial request/message concurrency.

`spawn A() pipe spawn B()` creates a typed, bounded actor data pipeline; a supervisor is not a data stage. Affinity, number of carrier threads, and mailbox size do not weaken supervision or sealed-state rules.

The proposed `Actor.pipe(A(), B(), ...)` and zero-argument-type `Actor.pipe(A, B, ...)` are new-actor factory forms of that pipeline, while `Actor.connect(a_ref, b_ref)` connects existing actors without changing their supervisor. These must share the same post-start admission, ownership, capacity and DATA/CONTROL separation guarantees. The deferred factory proposal returns a single-use builder; only `.start()` attempts to create the new graph. Nested builders can define explicit child-supervisor scopes without changing the owning supervisor of already-running actors. See [chapter 14](14-actor-pipeline-factories.md) and [chapter 15](15-nested-actor-pipelines.md); all factory syntax remains **TARGET / NOT_VERIFIED**.

## Stateful communication protocols (candidate v1)

In addition to message types, an actor may declare a type-level protocol with state-specific legal messages, required replies and explicit terminal completion. This refines the **same actor kind** and never exposes its sealed mutable state. The static guarantee requires an affine, incarnation-fenced `ProtocolHandle` rather than an aliasable `ActorRef`; unproven or remotely mutable state must be checked dynamically or rejected. A successful state transition is proved only after a matched reply and runtime state commitment; `get_done()` still means physical completion, not merely terminal protocol state.

See [actor protocol typestate v1](../language/actor-protocol-typestate-v1.md). **TARGET / NOT_VERIFIED**: the linked source-free checker and tests are not parser, formatter, backend or guest-execution evidence.

## Typed group pub/sub (TARGET)

ActorGroup membership does not automatically subscribe an actor to any message topic. Typed `Topic<T>` and affine `Subscription<T>` introduce explicit bounded fan-out without changing direct actor DATA send, sealed state, or supervisor CONTROL delivery. The portable core requires atomic `RELIABLE` reservation, per-topic sequencing and generation-fenced cancellation; lossy/latest policies and membership monitors are separately versioned. See [actor pub/sub v1](../language/actor-pubsub-v1.md) for the proposed language contract, conformance gaps and executable **source-free** model.


## Experimental browser compatibility profile

The [browser profile](23-browser-compiler-profile.md) documents historical direct fields and serial receive behavior, not sealed-state target certification.
