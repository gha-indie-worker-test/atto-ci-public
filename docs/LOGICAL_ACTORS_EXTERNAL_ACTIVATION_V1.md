# External activation and lost-wakeup protocol for suspended actors — proposal v1

**Status:** Design proposal only. This document defines how work activates an actor whose execution is absent. It does not define distributed actor identity, consistency modes, mailbox storage, replication or durable continuation serialization.

## 1. The physical constraint

A suspended or nonexistent process cannot poll a queue, execute a mailbox loop, receive an in-process callback, renew a lease or run application code. Therefore an actor that has scaled to zero cannot itself remain the pull consumer.

Some component that is still executing must detect work and arrange activation. This component may be a managed queue integration, push endpoint, resident poller or scheduled reconciler. Activation is a control-plane action; it is not a callback delivered into a process that does not exist.

## 2. Responsibility boundaries

This proposal owns only the external activation protocol:

- detect that authoritative work may be pending;
- preserve a durable obligation to activate an actor;
- coalesce, retry and reconcile wake hints;
- activate a bounded execution when capacity is available;
- avoid lost wakeups across enqueue, idle transition and process crash.

Canonical adjacent contracts:
- [atto-spec #575](https://github.com/atto-lang/atto-spec/pull/575) owns logical actor identity, incarnation and distributed state/consistency semantics;
- [atto-common-source #284](https://github.com/atto-lang/atto-common-source/pull/284) owns mailbox admission, delivery leases, acknowledgement and activation/mailbox lifecycle invariants;
- [atto-common-source #285](https://github.com/atto-lang/atto-common-source/pull/285) owns replicated authority, election and takeover contracts;
- [atto-durable-objects.atto #16](https://github.com/atto-lang/atto-durable-objects.atto/pull/16) owns replicated durable actor state design;
- [atto-spec #543](https://github.com/atto-lang/atto-spec/pull/543) owns durable continuation / uncertain external-effect modeling;
- [atto-source.java #1480](https://github.com/atto-lang/atto-source.java/pull/1480) owns Java task continuation-frame implementation work.

Do not restate their identity, storage, consistency, lease, replication or checkpoint contracts here. This proposal composes with them.

## 3. Activation adapter modes

An adapter may use one of these modes:

1. **Managed event source:** a cloud platform observes a queue and invokes a function when work exists.
2. **Push wake endpoint:** the queue sends an HTTP/event notification to an activation endpoint. The notification is a hint unless the provider's delivery lease is explicitly adopted as the message-delivery authority.
3. **Resident puller:** a live worker polls the durable queue and asks the actor runtime to activate the logical actor.
4. **Periodic reconciler:** a scheduled or continuous control-plane task scans durable activation obligations and reissues missing wakeups.

For a strict pull-consumer API, prefer a wake-only push signal: after activation, the actor requests a bounded batch through the mailbox adapter. A managed queue integration that directly leases and passes a batch is a different delivery mode and must preserve its own acknowledgement/visibility semantics.

## 4. Durable activation obligation

A successful enqueue must durably create both:
- the accepted mailbox record; and
- an activation obligation identifying the mailbox revision that may require execution.

They must commit atomically, or through a separately verified transactional-outbox protocol. A process-local callback or best-effort publish after enqueue is insufficient: a crash between message commit and notification could strand work.

Model the obligation as a monotonic mailbox/activation revision, not a boolean that an old worker can clear unconditionally. A clear/settle operation must include the observed revision and current authority epoch; it may clear only the exact obligation it observed and only when the authoritative mailbox has no eligible work at that revision. A newer enqueue must not be erased by a delayed clear.

## 5. Atomic check-and-register

The transition to idle must not have a gap between checking the mailbox and registering interest.

Required semantic operation:

`check_mailbox_and_register_interest(actor, observed_revision)`

It must behave as one linearizable operation:
- if eligible work already exists, return `work_pending` and arrange activation;
- otherwise, register interest before returning `waiting`;
- an enqueue ordered after waiter registration must create a durable activation obligation and make the waiter eligible for notification;
- an enqueue ordered before the check must be observed by the check.

An implementation may use a transaction, compare-and-swap on a revision, a broker primitive with equivalent guarantees, or a durable outbox plus reconciliation. Two unrelated reads/writes are not equivalent.

## 6. Notifications are hints

Wake hints may be duplicated, delayed, reordered, coalesced or lost. They must never be the source of truth.

The activation manager:
- rechecks the authoritative mailbox/obligation before starting execution;
- coalesces many hints for one actor into bounded activation work;
- tolerates a hint arriving after the mailbox has become empty;
- does not clear a newer obligation when acknowledging an older hint;
- periodically reconciles durable obligations so a lost hint does not strand work.

A single notification should not imply one serverless invocation per message. The scheduler should admit bounded batches under explicit concurrency and resource budgets.

## 7. Activation and process failure

An activation request does not itself grant authority to mutate actor state or acknowledge mailbox messages. The activated execution obtains current ownership through the canonical mailbox/lease contract. Stale executions must be rejected at the authoritative commit/ack boundary.

After process crash:
- mailbox records and activation obligations remain authoritative;
- in-memory hints and waiters may be discarded;
- a reconciler or queue integration rediscovers pending obligations;
- a replacement execution rechecks current state and authority before processing;
- any prior execution that resumes late cannot commit using stale authority.

Activation is at-least-once. Duplicate activation is safe because it is idempotent and because ownership/ack is fenced elsewhere; it is not evidence of exactly-once message processing.

## 8. Liveness assumptions

Safety properties can be checked without assuming the actor process is alive. Eventual activation requires additional environmental assumptions:
- durable mailbox/obligation storage remains available;
- some adapter or reconciler is eventually scheduled;
- scheduler capacity eventually becomes available;
- retry/reconciliation is fair and not permanently suppressed;
- provider outages eventually recover or are surfaced as terminal operational errors.

Do not claim a fixed activation-latency bound without a bounded provider, scheduler and storage model.

## 9. Verification requirements

The reference finite-state model is tracked in [atto-formal-verification #4](https://github.com/atto-lang/atto-formal-verification/pull/4). It models bounded enqueue revisions, waiter registration, droppable hints, reconciliation, activation, process crash, claim/ack and stale acknowledgement.

Required follow-up implementation tests:
1. enqueue immediately before, during and after idle registration;
2. crash after durable enqueue but before notification;
3. drop, duplicate, reorder and coalesce wake hints;
4. stale obligation-clear racing with a newer enqueue;
5. activate twice and prove only one current execution can commit;
6. crash after claim but before ack and verify redelivery;
7. ensure one wake drains a bounded batch rather than spawning unbounded invocations;
8. stop/cancel while activation is in flight;
9. exact-head provider adapter and compiled guest tests for each claimed backend/profile.

The finite model is a bounded safety oracle under stated assumptions. It is not a provider proof, unbounded liveness theorem, consensus proof or backend implementation receipt.

## 10. Non-goals

No new language keyword or public syntax is proposed here. No claim is made that AttoLang currently supports durable actor processes, queue activation, AWS Lambda/GCP Cloud Run adapters, cross-process continuations, provider-level exactly-once effects or five-backend parity.

A local actor remains cheap and process-resident by default. External activation is an optional runtime/deployment capability; unsupported target profiles must be explicitly reported rather than silently downgraded.
