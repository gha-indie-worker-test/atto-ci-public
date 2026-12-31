# ActorTargets v1 — broadcasting to known mailboxes from a receiver

**Draft design.** All syntax below is proposed. No compiler, ABI or guest
execution is certified. The initial scope is bounded, local DATA delivery.

## A neuron with forty downstream connections

A graph builder already holds the authorized references for a receptor's
forty downstream neurons. It should be able to connect them once and let
the receptor send a scalar to each on every turn. No numeric actor ranges,
stdout hooks, subscription broker or knowledge of heap placement is needed.

```atto
define actor Relay(ActorTargets<int> downstream) as
  state {
    val ActorTargets<int> targets = downstream;
    let int admitted = 0;
  }
  receive(ActorMail<int> mail): void using state.read, state.write, sends int {
    val report = self.targets.broadcast(mail.value);
    self.handle_state(critical-write |s| -> {
      s.admitted = report.admitted_count;
    });
  }
end
```

Here the count is telemetry. A barrier waiting for forty replies must instead
abort or explicitly account for every rejection before waiting. Blindly
repeating the broadcast can double-send to successful members.

### Wiring and ownership

Inside an authorized supervisor's admission path, given ready handles
`left` and `right`, build `val edges = ActorTargets<int>.of(left, right)?`
and supply `edges` as the constructor argument to `Relay(edges)` during
[explicitly supervised spawn](../spec/13-supervisor-hierarchies.md).
The enclosing callable propagates construction failure. Existing spawn
authorization, rollback and readiness checks still apply. Constructor
parameters here denote proposed immutable initialization inputs available
before on_start, never a new root or implicit supervisor.

* `ActorTargets<T>.of(...)` returns a checked result with a finite,
  statically bounded list in argument order. Zero entries are legal.
  V1 takes an explicit list, with a portable maximum of 256. Evaluate
  arguments once left to right. Reject larger lists before code generation.
* Each argument must project to a duplicable DATA send capability accepting
  T. Concrete receiver types may differ. Check the **mail payload**, not
  equality of actor class names. A raw ID, affine session endpoint, CONTROL
  handle or missing send authority cannot be coerced. No implicit widening
  of the sender's [outbound contract](TYPED_ACTOR_MESSAGE_CONTRACTS_V1.md).
* Validate the whole list before publication. Reject duplicate destinations
  by runtime, tenant, actor identity and incarnation, even through aliases.
  Return DuplicateTarget, InvalidTarget (including unauthorized, foreign or
  stale references) or ResourceLimit on failure. No partial list escapes.
  Copy only narrowed send capabilities into the owner's bounded storage.
  Never share mutable guest pointers, pin a worker or keep a target alive.
  Release reservations exactly once on failure, teardown or restart.
* Membership is fixed for this sender incarnation. A restart requires new
  authorized wiring. An old handle never follows a replacement. V1 supports
  many senders sharing a destination. Dynamic rewiring and cyclic bootstrap
  are deferred. [ActorGroup and Topic](../language/actor-pubsub-v1.md)
  retain their existing selection and subscription semantics.

### Sealed state and effects

`self.targets.broadcast(expr)` is a narrow compiler-recognized operation on
a private immutable ActorTargets field of the current actor. The field name
is arbitrary. Resolve by nominal owner and field type, never spelling alone.
It is **not** permission to evaluate `self.targets`, expose an iterator,
assign the field, call through another actor or bypass
[guarded state](../language/actor-attached-state-and-lifecycle-v1.md).

1. Require an active receive turn, state.read and the same outbound effect
   and authorization as a direct DATA send of T. Reject this operation
   inside either kind of state guard, even through a helper.
2. Under a short critical-read, obtain a turn-local immutable routing
   snapshot. End the guard before evaluating the payload or admitting mail.
   The snapshot cannot escape or be serialized. A backend may borrow
   stable runtime metadata for the duration of this synchronous operation.
3. Evaluate the payload once, including for an empty list. Evaluation
   failure admits nothing. V1 admits only fixed-size copyable sendable
   scalars (int and bool). Reject owned, borrowed, mutable, affine and
   transfer-only payloads even for zero or one member.

### What broadcast returns

`broadcast(T) -> BroadcastReport` is synchronous, non-suspending and
must-use. Reserve bounded report storage before the turn. Expose
`count`, `admitted_count` and checked `status_at(index)` in construction
order. The report contains scalar results only and conveys no authority.
An empty list returns both counts zero. A bad index is a bounds error.

Attempt one nonblocking DATA admission per slot in order, continuing after
failure. Each attempt linearizes independently with ordinary send. Check
authority, tenant and generation at admission, then lifecycle and capacity.
Report **Denied** for failed authority before revealing liveness, **Stale**
for an authorized retired generation, **Closed** for a closed current
mailbox, **Full** for backpressure, otherwise **Admitted**. Preserve more
restrictive source send failures as Denied. No all-or-nothing guarantee,
retry, waiting for space, inline receive, implicit spawn or rollback of
accepted mail. A later handler failure does not revoke earlier admissions.

Admitted means queued, never processed or acknowledged. Apply normal
per-sender FIFO to each mailbox, including interleaved direct sends.
No cross-mailbox completion order is promised. For a completed turn,
charge every attempt against its work budget. Require bounded storage and
work for the full operation up front, including worst-case fan-out. No
runtime code generation, tracing-GC dependency or unbounded queues.
A backend lacking this profile must diagnose unsupported use before
executable output. Transport via printing cannot satisfy this contract.

### Review and evidence

* Should the first release keep the shorthand or require a separate
  immutable output port? Both must preserve the same state isolation.
* Can a later version support a bounded builder or explicit shared payloads
  without weakening the admission and cleanup rules?
* Require positive and negative compiled guest fixtures, a transport trace
  with slot outcomes and separately drained receives, and rejection of
  direct projection, nested effects and unsafe payloads. Include 40-way
  and 32-way graph stages, stale generations and partial backpressure.
  Host reference tests alone establish no runtime support.
