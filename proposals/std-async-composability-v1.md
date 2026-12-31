# std.async composability v1

Status: draft target; NOT_EXECUTED. No new grammar or existing support claimed. Reconcile with canonical await/with, callable types, actor scheduling and effects before normative adoption.

## API inventory
Public fnc/mtd identifiers snake_case; types UpperCamelCase. Reuse Future, TaskFuture, ActorFuture, Channel and Stream rather than duplicate types. Future: all, all_settled, any, race, map, flat_map, on_complete, from_callback. Orchestration: parallel, parallel_limit, map_limit, each_limit, filter_limit, retry, timeout. AsyncQueue: submit, try_submit, drain, pause, resume, close, shutdown. Rx: map, filter, flat_map, concat_map, switch_map, merge, zip, combine_latest, buffer, window, debounce, throttle, subscribe. No waterfall or series; native sequential control flow suffices.

## Semantics
Future.all aggregates existing handles; parallel_limit/map_limit admit deferred operations with at most N active jobs; reject N <= 0. Preserve input order for ordered maps. Specify fail-fast versus all-settled, cancellation of owned children only, deadline inheritance and cleanup before scope exit. Optional typed completion callbacks observe the same operation, never start a second operation; terminal state linearizes once; registration before/after completion delivers once per accepted registration. No duplication of linear results: callbacks and await require explicit ownership-safe observation or transfer. Foreign callback adapters tolerate duplicate/late callbacks without double completion; unregister or fence on cancellation. Never invoke user code under internal locks. Actor callbacks execute in authorized actor context; no cross-actor borrowed captures.

Queues distinguish pending capacity from active concurrency; admission is bounded; drain means pending and active both zero; close rejects new admission; shutdown policy explicit. Streams distinguish cold/hot, single/multiple subscribers, demand and bounded overflow; no implicit unbounded buffering. Subscription cleanup and error/termination propagation are deterministic. Shared scheduler contracts support single/multi-thread modes, explicit suspension effects, zero-GC-capable AOT; fusion only if observable ordering/effects preserved.

## Acceptance
Canonical positive/negative guests, exact-head execution across Tier-1, race/cancellation stress, allocation accounting, formal terminal-state and queue bounds proofs. Related #905 #906; atto-platform-conformance#2327; atto-formal-verification#125.

## Static callable requirements

A compiler MUST reject a suspending callable in a non-suspending slot during type checking, before emitting an executable. This applies to user-defined APIs and standard library APIs alike. A warning or a runtime trap fails this requirement.

The [suspension spelling contract](../language/susp-effect-shorthand-v1.md) assigns the same effect to `suspends`, `susp`, `⧖` and `∂`. Examples here use `suspends`. The package name `std.async` introduces no effect keyword.

| ID | Required behavior |
| --- | --- |
| EFFECT-001 | Preserve the declared may-suspend effect as part of the callable type. |
| EFFECT-002 | Reject a suspending value wherever the required callable excludes suspension. |
| EFFECT-003 | Keep the effect even if a body has no await or optimization proves immediate completion. |
| EFFECT-004 | Preserve effects through aliases, inferred type arguments, higher-order returns and indirect dispatch. |
| EFFECT-005 | Check transitive effects at invocation. Propagate summaries through recursive groups until stable. |
| EFFECT-006 | Apply the rule to fnc and mtd references, lambdas and closures. |
| EFFECT-007 | Reject overrides that add suspension beyond an interface contract. |
| EFFECT-008 | Forbid implicit await, effect erasure and silent redirection to a suspending operator. |
| EFFECT-009 | Ordinary map, filter, reduce and each require non-suspending callbacks. |
| EFFECT-010 | Declare suspending worker slots explicitly. Check optional completion callbacks separately. They default to non-suspending. |
| EFFECT-011 | Check the result type independently. Returning an existing Future does not itself imply suspension. Retain its latent effects. |
| EFFECT-012 | Require the same pre-emission rejection on every supported backend. |

### Minimal pair

```atto
pub fnc main(): int {
  const inc: fnc(int) -> int =
    suspends |int x| : int -> x + 1;
  return inc(41);
}
```

Reject at the initializer because the declared slot excludes suspension. Removing only the marker yields an ordinary callable and result 42. The same mismatch must be diagnosed when an ordinary map accepts a generic result type. Inferring a different result cannot change the permitted invocation effects.

For the reverse direction, [effect rows](../spec/23-effects-and-lifetimes.md) use upper bounds. An ordinary callable satisfies the suspension bound alone. Calling convention compatibility and any explicit adapter requirement remain separate decisions. This document grants no implicit conversion.

### Acceptance evidence

Report expected and supplied effects and the source position. An accepted negative case is FAILED. A syntax error, generic unsupported-feature rejection or compiler crash cannot establish effect checking. Require a matching positive control and record the compiler revision, diagnostic and absence of emitted artifacts on rejection.

[Typed local fixtures](https://github.com/atto-lang/atto-platform-conformance/pull/2328) isolate the effect. [JS scalar draft](https://github.com/atto-lang/atto-source.js/pull/1347) covers this narrow case. Collection calls, generic inference and interface dispatch require independent evidence. Track work in [#908](https://github.com/atto-lang/atto-spec/issues/908).
