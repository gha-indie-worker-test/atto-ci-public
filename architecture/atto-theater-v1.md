# Atto Theater v1 — platform naming and component boundaries

**Decision:** Accepted architecture naming (2026-11-21).  
**Implementation status:** Design/organization contract only. No compiler or guest-runtime support is certified by this document. Promoted 2026-12-22 with conformance obligations in [`../conformance/theater-v1.json`](../conformance/theater-v1.json).

AttoLang uses the **Atto Theater** identity for its actor application platform, analogous in *role* to Erlang/OTP, without assuming identical implementation or semantics.

## Canonical names

| Responsibility | Canonical name | Boundary |
| --- | --- | --- |
| OTP-style actor application platform | **Atto Theater** | Umbrella for higher-level fault-tolerant actor services and applications |
| Supervision framework | **Atto Director** | Child specifications, restart strategies, lifecycle policy, escalation and hot-upgrade coordination |
| Actor groups and message subscriptions | **Atto Ensemble** | ActorGroup membership, scoped registries, typed topics, subscriptions and pub/sub fanout |
| Underlying execution engine | **Atto Runtime** | Actor execution, scheduling, bounded mailboxes, isolation, capabilities, CONTROL/DATA delivery, memory and I/O primitives |

**Director**, **Ensemble**, and **Runtime** are subsystem/product names, not mandatory new keywords. Preserve established AttoLang-facing technical concepts such as `Supervisor`, `ActorGroup`, `Topic<T>`, `Subscription<T>`, `ActorRef`, and `ServerActor<Msg, Reply>`. In particular, do not rename `Supervisor` to `Director` in source language grammar.

### Ownership and layering

```text
Atto Theater (application platform / public composition)
  ├── Atto Director  (supervision and lifecycle policies)
  └── Atto Ensemble  (actor groups, registries, pub/sub, subscriptions)
           │
           ▼
      Atto Runtime   (engine: actors, mailboxes, scheduler, isolation)
```

- Theater is a cohesive product/documentation umbrella. Do **not** create an additional scheduler or duplicate the runtime simply to implement Theater.
- Director is policy built on authenticated runtime supervisor primitives. Application-level components may implement reusable policies in `.atto`; the runtime owns capabilities and CONTROL-lane admission.
- Ensemble is a policy/service layer using runtime actor messaging and membership primitives. Its broker and subscriptions are not privileged to forge supervisor messages.
- Shared reusable abstractions should be backend-neutral and defined in portable `.atto` where practical, with minimal capability-checked host/target primitives.
- Avoid dependency cycles: runtime never imports Theater/Director/Ensemble framework code. Director and Ensemble may coordinate through explicit public lifecycle hooks without reentering registry locks.

## Stable technical distinctions

### Atto Director

- Owns supervisor trees, typed child specs, `one_for_one`, `one_for_all`, `rest_for_one`, restart intensity, termination ordering, escalation, and application lifecycle policy.
- Actor `panic` remains supervisor-directed and **not interceptable by the panicking actor**. Supervisor CONTROL delivery remains separately authenticated from ordinary DATA messages.
- Hot-code upgrade and child replacement must preserve generation/epoch fencing, bounded cleanup, and ownership/capability safety. No claims of hot-upgrade completeness are implied here.
- Existing `Supervisor`, `ApplicationSpec`, typed server and state-machine APIs remain the technical public interface. `Director` is the named framework that houses them.

### Atto Ensemble

- **Membership is not subscription:** joining an `ActorGroup` only grants/discovers scoped membership; it does **not** silently subscribe an actor to topics or cause broadcast delivery. Topic subscription is separate and explicit.
- A single actor may belong to multiple groups where authorized. Membership, subscriptions and topic publishing must respect group/tenant scopes and capability ownership.
- Subscriptions are revocable and lifecycle-bound; stale actor incarnations, revoked handles and retired group generations must fail closed. Cleanup should be idempotent and must not trigger callbacks while holding group/registry/topic locks.
- Published DATA messages cannot be confused with supervisor CONTROL notices. Type restrictions, sendability/serializability, bounded queues and backpressure must be enforced at the proper boundary.
- Distinguish local atomic delivery contracts from any future remote/partitioned semantics. Distributed ordering, durability, replay, delivery guarantees and broker storage are **not** implicitly promised by the name Ensemble.
- Preserve existing public `ActorGroup`, `Topic<T>`, and `Subscription<T>` names; introduce no special compiler syntax solely for branding.

### Atto Runtime

- Continues to own the actor scheduler, work budgeting, isolated memory, actor incarnation identity, mailbox admission, transport-safe envelopes, timers/I/O primitives, and authenticated priority CONTROL paths.
- Provides stable capability-checked interfaces to Director/Ensemble rather than embedding high-level restart policy or pub/sub subscription logic in every compiler backend.
- Backend-specific engines may differ internally, but observable guest semantics require independent conformance evidence.

## Built-in standard-library layout and repository ownership (owner direction 2026-12-01)

Theater is an integrated AttoLang standard-library and runtime subsystem, not a separately installed framework. All production implementations belong in the respective `atto-source.*` repositories. Do not create standalone Theatre, Ensemble, Director, Stage, Chorus/PubSub, or other component repositories. The canonical public namespace target uses the spelling `theatre`, independently of the existing Theater product title and historical filenames.

```text
std.theatre
├── stage
├── director
├── ensemble
│   ├── groups
│   ├── pubsub
│   ├── registry
│   ├── keyed
│   ├── sharding
│   ├── router
│   └── placement
├── cluster
├── persistence
├── application
├── deployment
├── events
└── telemetry
```

| Public module | Responsibility |
| --- | --- |
| `std.theatre` | Built-in application-platform facade; no second execution engine |
| `std.theatre.stage` | Scoped application execution and authorized placement binding |
| `std.theatre.director` | Supervisor trees, restart policy, escalation and lifecycle |
| `std.theatre.ensemble` | Typed actor coordination and independent service composition |
| `std.theatre.ensemble.groups` | Scoped membership, multicast and observation |
| `std.theatre.ensemble.pubsub` | Typed topics, explicit subscriptions and bounded fanout |
| `std.theatre.ensemble.registry` | Named/scoped actor lookup and incarnation-safe discovery |
| `std.theatre.ensemble.keyed` | Logical keyed references and on-demand activation |
| `std.theatre.ensemble.sharding` | Stable shard mapping and actor-per-key / keys-per-actor profiles |
| `std.theatre.ensemble.router` | Typed routing policies and admission outcomes |
| `std.theatre.ensemble.placement` | Authorized shard placement and epoch fencing |
| `std.theatre.cluster` | Node membership, coordination and partition semantics |
| `std.theatre.persistence` | Durable state, snapshots, recovery and replay |
| `std.theatre.application` | Typed application specifications and deterministic startup/shutdown |
| `std.theatre.deployment` | Deployment descriptors, target profiles and controlled upgrades |
| `std.theatre.events` | Typed application event abstractions, distinct from supervisor CONTROL |
| `std.theatre.telemetry` | Bounded diagnostics, metrics and tracing; no implicit authority |

These 17 namespace paths (root plus 16 descendants) are the agreed layout target. This decision does not ratify new keywords, exact import grammar, individual API signatures, wire protocols, or a claim that any module is already implemented. Existing APIs and compatible imports must not be broken by a silent rename; use an audited migration if needed. Chorus may remain a descriptive name for PubSub, not a second implementation or additional module path.

- `atto-spec` defines canonical public paths, semantics, capability and profile rules.
- `atto-common-source` owns portable reference .atto code and shared contracts, not a separately required runtime distribution.
- Each `atto-source.*` owns production stdlib integration and runtime primitives for its target. Preserve existing runtime, scheduling, mailbox, actor identity and memory authority; share portable policies where feasible without a dependency on a new component repository.
- `atto-platform-conformance` owns executable positive and negative conformance and independent per-target evidence. `atto-compilers-parity-testing` owns differential execution.
- All eleven compiler repositories track this layout. Hardware, bootstrap and real-time profiles require an explicit capability/unsupported policy; an unsupported operation must fail closed, not silently simulate weaker semantics.
- Local use must not require network services. Distributed transports, durable stores and telemetry exporters are opt-in and capability checked. Sealed AOT and zero-GC-capable profiles must remain possible; no mandatory reflection, JIT or GC.
- Keep existing in-flight work canonical and integrate it rather than create competing modules. All callable names remain `snake_case`.

## Implementation and proof requirements

1. Inventory and integrate existing portable OTP-style actor-library work in [atto-common-source#74](https://github.com/atto-lang/atto-common-source/issues/74), including typed servers/state machines, Supervisor policies, timers and application lifecycle.
2. Make Director's supervisor primitives coherent with [Java runtime supervision tracking](https://github.com/atto-lang/atto-source.java/issues/114). Test bounded restarts, nested failures, supervisor-only panic, generation safety and shutdown order.
3. Make Ensemble's ActorGroup/pubsub separation explicit. Cover membership without subscription, authorization failures, cross-group isolation, duplicate join/leave, cancellation, unsubscription, stale incarnation and group retirement. Include lock/callback reentrancy regression coverage from [Java group cleanup audit](https://github.com/atto-lang/atto-source.java/issues/438).
4. Register executed positive and negative **guest** conformance cases in [atto-platform-conformance](https://github.com/atto-lang/atto-platform-conformance), and run against all supported `atto-source.*` backends. Record exact commit/tree, target, toolchain, number of executed steps, and outcomes `passed`, `failed`, `unsupported`, or `not executed`. Host-model-only, parser-only, and zero-step CI are not guest pass evidence.
5. Introduce public docs and examples using Theater/Director/Ensemble branding **without** breaking preexisting source/API names or conflating ActorGroup discovery with pub/sub delivery.

**Out of scope for this decision:** changing AttoLang grammar; inventing new actor keywords; claiming OTP-equivalent maturity; introducing automatic group subscriptions; rewriting existing runtime/backends; or releasing a new framework package before runnable conformance evidence exists.
