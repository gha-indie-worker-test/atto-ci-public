# Select arm policies and event combinations v1

**Status: owner-directed TARGET, not guest/compiler certified.** Extends [chapter 06](../spec/06-async-and-scheduling.md) and [counted select](counted-select-v1.md); preserves their enclosing wait modes, result types, effects, cancellation, fairness and ownership. Existing when/case arm introducers remain valid when used in an admitted enclosing wait mode. Bare select returns Future<T>; await select waits; do select is supervised and detached (not an immediate probe); try select is the immediate probe. No implicit wait or discarded Future. This amendment does not change match/switch or introduce global reserved words.

## Contextual syntax

```atto
loop {
  await select<void> {
    once startup >> val config -> initialize(config);
    ready<rl=3, per=1s> requests >> val req -> process(req);
    when<all>(orders >> val order, payments >> val payment) -> reconcile(order, payment);
    case shutdown >> val reason -> handle_shutdown(reason);
  }
}
```

An arm introducer is case, ready, when or once, recognized only at a select arm boundary. Bare case/ready/when are equivalent; bare once adds a lifetime commit limit of one. Optional angle parameters are compile-time policy metadata, never type arguments to the endpoint; the formatter preserves spelling, parameter order and comments. Both brace and over/end forms are targets. Existing operation syntax and arrow/body typing remain unchanged.

```ebnf
arm = introducer [ "<" (policy_alias | policy ("," policy)*) ">" ] operation "->" body ;
introducer = "case" | "ready" | "when" | "once" ;
```

For a combination, operation is a parenthesized comma-delimited list of at least two selectable operations; the metadata contains one of all, any or quorum=N. In this grammar empty angle lists, unknown/duplicate keys, multiple combination kinds and conflicting lifetime limits reject. All introducers share policy interpretation; when can additionally express a guard as when<guard=expr>. Bare when<bool_expr> is a candidate shorthand, not required until ambiguity with named metadata and nested angle tokens is resolved. No implicit Boolean conversion. Options do not change the outer select wait mode. Match remains on; switch remains case/default.

## Reusable typed policy parameters (owner-directed)

```atto
declare type MyReadyParams = Ready<rl=100, per=1s, burst=20>;

await select<void> {
  ready<MyReadyParams> requests >> val req -> process(req);
  ready<rl=100, per=1s, burst=20> other >> val msg -> process(msg);
}
```

Both spellings resolve to the same canonical compile-time Ready policy descriptor. Ready is a sealed intrinsic policy schema, not an ordinary runtime value type or a user-defined struct matched by field names. The explicit declare type form is admitted for this policy alias target, independent of general alias grammar qualification. Resolve lexical/import names and schema identity before expansion; chains of aliases are permitted, cycles, inaccessible or ambiguous aliases, wrong schema, unknown/duplicate keys, missing dependencies, nonconstant arguments and excessive expansion depth/size are errors. No arbitrary runtime expression, constructor, reflection or allocation is involved. No implicit fallback to an ordinary generic type argument. One alias alone or an inline named list is admitted in v1; mixing an alias with overrides or multiple aliases is rejected until explicit refinement rules are defined. Use the named formal binding algorithm in [parametric bundles](parametric-bundles-inference-v1.md). Defaults and unit-normalized constants are applied before canonicalization; a name is not a cache key. Formatter preserves the alias and source spelling. A shadowing ordinary type named Ready must not silently be interpreted as the intrinsic; only the resolved intrinsic schema is admitted.

The Ready alias applies to ready arms; other policy families (Once/When/Case) are not implicitly interchangeable. An alias describes configuration only: each arm activation has independent rate history, burst balance, cooldown and lifetime credits, even when two arms share the same alias or specialization. No shared rate limiter or implicit global quota; explicit shared policy state is a separate future API. Backend caches may intern immutable descriptors, never mutable state. Identical inline and alias descriptors must lower to equivalent policy IR and produce identical traces under equal inputs, clock and arbitration. AOT representation is bounded and requires no runtime type objects or JIT.

## Lifetime and commit accounting

Proposed default lifetime for static stateful arms is the nearest lexically enclosing loop **activation**, or callable/task activation if not inside a loop. Re-entering a select in the same loop activation reuses its arm state; exiting and entering a fresh loop, calling recursively, or starting another actor/task creates fresh state. Nested loops use the nearest loop. State identity includes lexical site, activation and actor generation; never share mutable state by source location alone. Counted selection preserves state across its rounds. Multiple in-flight invocations in one activation must share authoritative state and arbitrate atomically; until proved, reject overlapping stateful asynchronous invocations. Dynamic plan state is separate from inert descriptors; explicit ownership/reset APIs remain future work.

once means at most one **successful operation commit**, not body completion. once<count=N> admits N commits; ready<limit=N> or case/when with limit=N uses the same cap. Positive bounded integer N required. Failed/cancelled reservations do not consume credit. After commit, even a throwing or cancelled body does not refund a slot or restore data. Exhausted arms are disabled and must not register waiters. If no live arm can ever commit and no default exists, settle with typed SelectExhausted (or the enclosing immediate-probe miss contract); do not spin.

## Rate policy

ready<rl=3> limits committed selections to at most three in a sliding one-second interval. Explicit per=positive Duration overrides 1s; rl positive bounded integer, per requires rl. Use monotonic integer time and checked arithmetic; reject unrepresentable deadlines, unbounded configuration or quota failure before side effects. For clock t, evict committed times <= t-per; eligible iff fewer than rl remain. Equal timestamps count separately. This is an exact rolling window, not a fixed-window counter or token bucket; no boundary burst. cooldown=positive Duration imposes minimum separation between successful commits; combines conjunctively with rl and limit. Charge once per winning arm (not per constituent operation). No sleep/parking inside the coordinator; a suspended wait integrates the next eligible timer with the scheduler, an immediate probe registers nothing. Rate-disabled arms cannot consume/drop messages. Time progress alone never commits. Monotonicity violations fail closed, no wall-clock resets.

Burst extension: burst=B requires rl and a positive bounded integer B <= rl. It adds a token bucket conjunctively to the existing exact rolling cap; it does not relax that cap. For period P integer monotonic ticks, rate R=rl and B, represent credit in units of 1/P token, cap B*P, initially full. At time t, eligible credit is min(B*P, credit + R*(t-last_commit)); require at least P, subtract P only at commit and set last_commit=t. Use exact checked wide arithmetic or a proven saturation-before-multiplication algorithm; no floating point or unchecked overflow. Reject nonrepresentable bounds and backwards time. A failed reservation, guard, cancellation or losing arm cannot charge or reset credit. Delay until both rolling-window and token constraints permit a commit; use ceiling division for a fractional refill deadline. Example R=100/P=1s, B=20: twenty simultaneous commits at a fresh activation, then at most one extra per 10ms subject also to the rolling cap. At most 100 commits in any trailing second. No burst option means only the rolling cap, not an implicit token bucket.

Guards are total, strict bool, non-suspending, effect-safe, cannot mutate, allocate unboundedly, acquire locks, consume data or invoke unchecked guest code in the arbiter. Use a checked immutable snapshot or registered versioned dependency, revalidate at commit; no arbitrary polling or untracked mutable dependencies. Until safe re-evaluation and wake semantics are implemented, reject dynamic guards. False guard does not consume credit or a message.

## Combination events

- all: every constituent can reserve and all commit at one linearization point, or none do.
- any: exactly one ready constituent commits. The selected payload is a typed tagged alternative carrying ordinal and value; no uninitialized bindings for losers. Same-name/common-type binding sugar requires separate type checking.
- quorum=N: exactly N distinct constituents commit together (not all currently ready); require 1 <= N <= arity. Return a typed set of selected ordinal/payload alternatives with stable source ordering; only proven present payloads accessible.
- For v1, source combinations admit only independently reservable channel receives. Repeated/aliased endpoints reject before registration, including dynamic identity collision. Closed, EOF and errors follow existing typed endpoint contracts; never fabricate a payload to meet quorum. Eager Future or NIO consumption, writes and cross-domain endpoints are not admitted until transactional adapters and ownership proofs exist.
- All operations evaluate once in source order under existing SelectPlan prefix/effect rules. Acquire reversible reservations by stable endpoint identity, not source order; publication/ownership transfer only after winning invocation and all policy/endpoint/generation checks pass. No observable partial consumption, no guest callbacks while reserving, no wait while holding partial reservations, release exactly once on losing/failure/STOP. A single coordinator may serialize commits; independent readiness notices are not proof of atomic reservation.
- within, sequence, priority/weight extensions, debounce, throttle, batch and concurrency limits remain tracked design targets, not silently accepted no-ops. Sequence needs explicit bounded ownership of partial progress, timeout/cancellation disposition and correlation; within needs a precise anchor and deadline tie rule. Existing outer selection policies remain intact.

## Refinement obligations

See [Ready policy alias and rate refinement](../formal/ready-policy-refinement-v1.md) for the algebraic safety arguments and bounded-arithmetic refinement.

Normalize into the shared SelectPlan with immutable arm descriptors and activation-owned policy state. Atomically linearize policy charges, selected endpoint consumption and one invocation winner against cancellation and actor STOP; execute only the winning body afterwards on its authorized lane. Default and immediate misses do not change policy or fair cursor. No rollback after commitment. Bound policy history, combination arity, registrations and generation identities before admission; physical retirement is separately accounted. No hidden GC or JIT requirement; AOT layouts derive bounds from compile-time configuration and explicit budgets.

Prove alias normalization equivalence, independent per-arm state, bounded burst credit, at-most-limit, rolling-window bound, all-or-none combination, exact quorum, no loser consumption, one winner per invocation, cancellation/commit exclusion and generation isolation. Liveness/deadlock/fairness claims require real concurrent refinement and stated scheduling assumptions; bounded sequential exploration is not that proof. Unsupported forms must diagnose before emitting artifacts. Guest matrix includes Java, LLVM, Rust, .NET, Wasm, JS, Forge, Cranelift and applicable HDL/realtime profiles, with exact source/tree, real stepful execution, negative ownership/effect tests, AOT and formatter round-trip.

The accompanying host oracle models only a bounded abstract commit state. It is not a compiler, channel implementation, real clock, concurrent memory model or portable guest proof.

## Typed compound receives and live edits (draft target)

Each arm has one logical identity. Resolve each constituent independently,
in source order, retaining its ordinal, endpoint identity, payload type and
transfer mode. Distinct inputs may have distinct types. An implementation
must reject unsupported payloads before emission. An integer representation
for Boolean storage confers no source-level conversion between bool and int.

```atto
const Future<int> pending = select<int> {
  when<all>(amount >> val n, approved >> val ok) -> {
    if ok then return n + 1; fi
    return n - 1;
  };
};
```

In this expression profile the projection returns the arm value. The
enclosing main continues. The order of writes cannot change the types
or ordinals of n and ok. A payload binding is scoped to its arm. For
ALL and full quorum the projection may use all bindings. For ANY and
partial quorum it must prove membership before reading a constituent.
Profiles without membership refinement must reject such reads. Only
committed payloads can be transferred. Copyable scalars use copy.
Noncopyable values require explicit ownership checks and a consuming
commit path. A failed reservation, cancellation or losing arm cannot
move a value. A retained descriptor cannot extend a lexical borrow.

The proposed contextual spelling `select live from plan` starts an eager
Future. Its pending registrations follow published plan edits. Ordinary
`select from plan` retains the generation captured at invocation. Removing
the final arm leaves a live wait cancellable. Starting a snapshot on an
empty plan fails in this profile. A replacement keeps the logical position
and creates a fresh policy activation. Unchanged arms retain their history.
An edit must admit all replacement subscriptions before publishing any.
Failure preserves the previous order, version, eligibility and pending
waits. A committed result retains its original key, ordinal and version
even if a later edit precedes await.

For deterministic first-ready constituent selection, scan in source
order and take exactly the required count. FAIR arbitration between
logical arms is separate. A single compound win charges one turn and
one policy commitment. Output members are ordered by source ordinal.

### Receive lowering contract

The high-level descriptor records introducer, mode, required count,
ordered inputs (slot, ordinal, payload, transfer) and shape. A total
selection has product shape. A partial selection has alternatives shape.
The lowered select_receive operation records ordered source slots, mode,
take count and a decoder per input. For this copy-only profile i64 is a
checked signed integer and bool01 accepts only zero and one. Decode using
the winning source ordinal. A decoder failure after commit propagates
as a failure without replay. These records describe the receive portion
of a select site. They do not serialize projection code or confer authority.

The shared corpus lives under fixtures/select-plans/typed-v1 in
atto-platform-conformance. Its eleven positive programs and sixteen negative
programs exercise this bounded profile. The experimental JS spelling
`upon` currently accepts ordinary readiness. Distinct event-trigger
semantics remain open and are excluded from portable conformance.

### Dynamic receive groups (experimental copy-only profile)

An integer result plan may accept a mixed group with a typed projection.

```atto
p.add_all(7, amount >> val n, approved >> val ok -> {
  if ok then return n + 1; fi return n - 1;
});
```

The same binding rules apply to add_any and add_quorum (count after key).
Bind every input or none. Unprojected groups in SelectPlan<int> require
integer inputs. A projected arm yields Selection<int>.value and retains
the key, logical index and version. The winning generation supplies the
projection even if an edit replaces the key before the actor resumes.
Run it once on the owning lane after commit. Failure cannot replay inputs.

disable(key) withdraws live subscriptions while preserving membership,
position, physical capacity charge and policy history. enable(key)
stages readmission for all pending live waits before publication.
clear() removes all arms in one edit. No-op edits preserve the version.
Replacement activates the new descriptor. An all-disabled plan admits
live waits and rejects new snapshots. Existing snapshots stay pinned.
A pending live wait can still be cancelled while every arm is disabled.

### Guarded membership and batch publication (experimental)

Inside an ANY or partial quorum projection, `if selected(x) then`
introduces only x in the true branch. The argument must be an unresolved
binding of that arm. Nested checks can refine more members. Each proof
expires at its own fi. Compare the binding's source ordinal with committed
ordinals. Zero and false are present payloads. Compact result rank is
only a position in the ordered subset. A failed presence check cannot
read or transfer the absent payload.

```atto
p.edit {
  p.remove(10);
  p.add_any(11, a >> val x, b >> val y -> {
    if selected(x) then return x; fi
    return 0;
  });
};
```

The bounded profile admits only synchronous edits to p inside this block.
Apply operations in order against a private draft, enforcing capacity at
each step. No intermediate descriptor subscribes or commits. If at least
one operation changes the draft, stage the final membership for every
live wait and publish one version, even if later operations reverse an
earlier edit. An empty or entirely ineffective edit preserves the version.
An uncaught edit failure or failed final admission preserves the previous
generation and subscriptions. Pinned snapshots keep their original arms.
The transaction covers plan membership only. Host callbacks must avoid
external side effects and must never retain a borrowed editor.

### Buffered sends and cancellation (experimental copy-only profile)

`p.put_write(key, channel, value)` captures a checked copy at admission.
The input must match the channel payload. The write competes for one
logical turn and commits only when the channel can accept it. A closed
channel is terminal and receives no value. The receipt identifies the
winning arm and generation. A send has no received payload. Losing,
withdrawn or cancelled sends leave the queue unchanged. Replacing a
receive with a send on the same endpoint requires a writable subscription.

In this profile `f.cancel();` requests cancellation of that selection,
without closing any endpoint or consuming f. The owner must still join
the Future. Cancellation before commit revokes registrations, skips the
projection and reports cancellation at await. Repeated requests before
join are harmless. A request after commit cannot revoke the winner,
including while its actor continuation is queued. A consumed Future
cannot be cancelled. A plan wait yields Selection<int>, never bool.
