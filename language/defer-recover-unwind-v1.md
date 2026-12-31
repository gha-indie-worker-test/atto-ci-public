# Deferred cleanup and recovery chains (proposed AttoLang v1)

**Status: normative candidate; not an executable-backend parity claim.**

**Trap Result migration:** [trap-result-v1](trap-result-v1.md) now defines `trap expression` as returning `Result`, retaining the original caught Error rather than the obsolete Option/None wrapper. Existing restricted browser execution receipts below do not establish full new Result/error-join parity.
The Rust/Wasm browser compiler executes a **restricted synchronous
top-level free-function slice** of ordinary `throw Error(message)`, `trap`,
`try/catch/finally`, `defer`, `recover`, and `raise` with executable Wasm
guest traces. Actor, async/cancellation and full Error subclass parity remain
unverified. Java has experimental host recovery-chain work; LLVM has a
narrower synchronous normal-exit defer slice. Neither constitutes full
guest-source conformance across backends.

## Separate control effects

| Source effect | Ordinary `catch` | `trap expression` | Registered `recover` | Ultimate failure |
| --- | --- | --- | --- | --- |
| `throw Error` | Nearest matching catch in the caller chain | Capture as `Err(original Error)` inside `Result` at a reached trap boundary | **Only if still unhandled** on reaching an eligible recovery boundary | Escalate at actor/task boundary |
| `raise Error` | Bypass | Bypass | Nearest eligible recover callback | Parent task or supervisor CONTROL |
| `panic Error` | Bypass | Bypass | **Never locally recoverable** | Supervisor CONTROL / root fatal policy |
| cancellation, host fatal | Bypass | Bypass | **Never** | Scheduler / host policy |

The portable Error profile requires a statically validated built-in `Error`
or its subclass. The later [nominal trait reconciliation](cross-backend-semantics-reconciliation-v1.md#errors-macros-and-pipelines)
admits other values only with independently proven `Throwable`, `Raisable`
or `Panicable` conformance respectively, including valid inherited conformance.
The compiler must preserve original nominal identity and payload; a backend
without that representation must reject the extension before emission.
Distinguish
an application `raise` from host/runtime traps, allocator exhaustion,
authenticated cancellation and forced termination; none can be relabeled
as a recoverable application error.

A `throw` visits ordinary typed `catch` clauses and caller-side `trap`
boundaries **across the entire dynamic call chain to its task/actor failure
boundary before any `recover` callback is eligible**. A matching catch
consumes it; merely having a `try` does not. This includes a catch in the
caller's caller: a recovery registration inside a callee must not preempt
an outer caller's catch. A throw reaching a local `recover` registration
is **not** by itself proof that all caller catches have been exhausted.
If all catches/traps decline the throw, invoke eligible recovery callbacks
in their original LIFO registration order. If no callback handles it,
escalate at the explicit task/actor boundary, retaining original Error
identity and effect. A recover callback is not a second catch.

**Required implementation consequence:** full caller-chain catch precedence
requires a two-phase failure dispatch. Record eligible recovery registrations
in compiler-owned, lifetime-checked unwind metadata while searching outward
for ordinary catches; do not invoke a recover callback eagerly during this
search. A catch may win and discard these registrations without executing
them. If no catch wins, the recovery callbacks and any necessary suspended
typed continuations must remain valid despite cleanup of failed scopes.
Fail closed for any backend that cannot prove this ownership/lifetime and
resumption property. This cannot be implemented by installing one ordinary
Wasm exception handler at each local `recover` site.

## Panic cleanup scope (normative)

Decision 2026-12-27: a panic does not run `defer` or `finally` when it
happens inside an actor. Outside an actor, it does.

- **Inside an actor** means the panicking execution context belongs to an
  actor incarnation: a receive invocation, an actor lifecycle hook or
  constructor, or a Task owned by that incarnation. On such a panic no
  guest `defer` or `finally` runs, on any frame of that stack. The
  incarnation is failed and the panic goes to supervisor CONTROL.
  Runtime-owned retirement still happens: it fences mailbox admission, ends
  physically outstanding loans, releases compiler-owned guards (critical
  regions, escrow), and reclaims the incarnation's stacks and heap
  wholesale. Guest cleanup is skipped, not the runtime's.
- **Outside an actor** (top-level program code, free functions and Tasks
  not owned by an actor) a panic runs the remaining registered `defer`s and
  `finally` blocks exactly once, LIFO, then escalates to the root failure
  policy.
- In both cases panic is never caught by `catch`, `trap` or `recover`.
- Logical stack exhaustion is panic-class and follows the same rule.
- The rule covers `panic` only. `throw` and `raise` run cleanup as
  specified elsewhere in this document, inside or outside an actor.
- Memory: inside an actor a compiler need not emit per-owner drops on panic
  exits, because the incarnation's heap is reclaimed wholesale. Outside an
  actor the panic exit must release every live owner (the borrow checker's
  `drop_plan_v1::panic_drops` gives the LIFO list per panic site).

## AOT and deterministic memory obligations

These control effects must be representable as statically typed exceptional
control-flow edges and bounded per-invocation unwind metadata. Record live
owned resources, completed moves, borrow termination, and cleanup ordering on
every admitted exit. Ordinary return, `?`, throw, raise, panic and cancellation
must not cause double destruction or leak a transferred error payload. Catch
search must not run recovery registrations prematurely. The guest must not
require a tracing collector, dynamic code generation or mandatory stack-trace
allocation to implement these semantics. Backend host allocation and native
AOT claims require separate executed evidence; source-level contracts do not
certify either.

## Accepted source syntax (canonical v1)

For imperative exception statements, both braced and keyword/end-delimited `try/catch/finally` are target spellings with the same unwind rules; see [imperative try block styles](imperative-try-blocks-v1.md). This does not certify execution.


All of the following register a deferred cleanup; **the block form is
canonical** for an ordinary zero-argument cleanup:

```atto
defer { release_resource(); };
defer _ -> { release_resource(); };
defer || -> { release_resource(); };
defer (|int captured| -> _ -> {
  stdio.println(captured);
})(5);
```

In these cleanup-registration contexts, `_ ->` is a nullary lambda
shorthand, **not** an ignored one-argument lambda. A factory evaluates its
explicit arguments exactly once in source order during registration and
stores the captured values in compiler-owned frame slots. Cleanup does not
run until leaving the eligible scope. A failed argument evaluation never
registers a partially initialized cleanup.

Recovery has an explicit two-parameter handler:

```atto
recover |err, cursor| -> {
  stdio.println(err.message);
  return 9;
};

recover |ErrorView err, RecoveryCursor cursor| -> {
  if err.is_raise then
    return 9;
  fi
  cursor.next();
};

// Compatibility/factory form remains admitted:
recover (|int fallback| -> |err, cursor| -> {
  return fallback;
})(9);
```

## Prefix-only pipeline registration (owner-confirmed correction)

A pipeline has its own evaluation context; it is not the containing
function's cleanup registration context. The registration keyword must
precede the capture pipeline:

```atto
defer 5 |> |int x| -> || -> {
  stdio.println(x);
};

recover 5 |> |int x| -> |e,c| -> {
  return x;
};
```

The parenthesized factory stage and immediately invoked factory forms
remain admitted. Evaluate the capture input/stages once, in source order,
and install the resulting handler in the eligible containing lexical
cleanup context only after successful capture evaluation. A failed
capture must leave prior registrations intact without installing a
partial handler. Capture ownership and scope lifetimes remain checked.

The input-first forms `5 |> defer |int x| -> || -> {}` and
`5 |> recover |int x| -> |e,c| -> { return x; }` are **retracted**.
Reject them at compile time, including after chained stages, in
initializers, return expressions, and nested call arguments. Neither
keyword is an ordinary pipeline stage. The formatter must not rewrite
these invalid forms into a valid prefix statement. No backend may claim
support based on silently lifting a pipeline stage into its caller's
registration context.

**Function-pipeline scope:** A named or anonymous callable stage owns
its lexical registrations; normal return runs its own defers and retires
its unused recover handlers before the caller resumes. A later caller
failure cannot invoke a retired stage handler. Escaping failures use the
existing two-phase caller-chain dispatch, never a transfer of registration
ownership. Both bare and full input-first defer/recover stages reject,
even as standalone statements. A prefix registration may compute its
captures through ordinary stages, but installs only after successful
evaluation. Non-escaping capture and unwind metadata should use checked
frame slots; reject unsupported ownership/escape cases rather than
requiring a managed closure. Native direct match/switch/if stages are
lexical control-flow regions, not synthetic callable invocations.

The inferred handler parameters are compiler-issued `ErrorView` and
`RecoveryCursor`; explicit annotations must use these respective special
types. The formatter should prefer `defer { ... };` and
`recover |err, cursor| -> { ... };` while retaining factory syntax when
captures are present. A bare `recover { ... }` is intentionally not admitted
because error/cursor handling must be explicit.

### Owner-approved callback factory pipelines (implementation target)

The registration keyword precedes the entire functional pipeline. The
following forms are equivalent to their explicitly invoked factory
counterparts, using the existing statically typed registration mechanism:

```atto
defer 5 |> (|int captured| -> || -> {
  stdio.println(captured);
});
recover 9 |> (|int fallback| -> |ErrorView err, RecoveryCursor cursor| -> {
  stdio.println(err.message);
  return fallback;
});
defer (5, "hello") |> (|int captured, string msg| -> || -> {
  stdio.println(captured);
  stdio.println(msg);
});
```

A direct pipeline into an inline factory evaluates its input(s) once in
source order at registration, binds the factory parameters, and installs
the resulting callback only after successful evaluation and capture.
The inner callback is not invoked by the pipeline. Parenthesized positional
inputs use the same arity, type and ownership checks as the equivalent
factory call. Both `_ ->` and `|| ->` denote the inner nullary cleanup.

For general callable-producing pipelines, the target grouping is
`defer (a |> b |> c);` / `recover (a |> b |> c);`, with the full
pipeline evaluated at registration, and the final callback's latent
effects checked separately. `a |> defer factory` and `a |> recover factory`
are not registration syntax. This does not change ordinary functional or
actor pipeline semantics or introduce implicit suspension. A suspendable
callback requires existing effect/lifetime admission; no borrowed value
may outlive its valid scope and no recovery handle may escape.

The direct static factory subset is proposed for implementation in
[atto-source.rs #693](https://github.com/atto-lang/atto-source.rs/pull/693).
General multi-stage and named callable-valued pipelines, suspendable
callbacks, formatter support, and other backends remain separately gated.
Require positive/negative compiled guest traces for once-only capture,
LIFO cleanup, normal return versus failure, arity/type mismatch,
failed registration, and cursor non-escape. This amendment is a language
target, not evidence that any new syntax has passed guest execution.

`ErrorView` is a **non-escapable, read-only, scope-bound view** over the
original failure. The initial verified browser profile exposes only
`err.message: string` and `err.is_raise: bool` (true for an escalated
`raise`, false for an ordinary unhandled `throw`). The handle itself
cannot be stored, returned, moved, cloned, captured, or sent to another
actor. Those properties do not allocate another Error or change the
underlying Error identity. `RecoveryCursor` is also non-escaping; in the
admitted profile its only operation is terminal `cursor.next()`.

**Fail-closed hardening and inferred escaping effects:** A recovery
handler's compiler-issued error and cursor binding names cannot be shadowed
by nested local bindings. The browser checker computes a two-channel
(`throws Error`, `raises Error`) *escaping* effect summary for each typed
function by monotone call-graph fixed point, including recursive call groups
and effectful argument evaluation. Ordinary `catch (Error e)` discharges
`throws` from its protected body; its handler is checked separately. A
caller-side `trap expression` discharges only ordinary `throws` of the
expression; neither mechanism discharges `raises`. Consequently a function
that catches its own ordinary throw, or traps that throw, can be invoked
inside `defer`, `recover`, or `finally` without causing a false rejection.
In the historical restricted browser profile, a cleanup body's remaining
escaping throw/raise is rejected before Wasm emission, including indirect
calls through a cycle; see the extended callback target below. Callback registration
does **not** discharge its enclosing function's effect merely because a
`recover` exists: an outer caller's `catch` or `trap` must retain priority.
Effects of potential unreachable statements/handlers may still be
overapproximated until full CFG reachability and effect polymorphism are
implemented. Panic, forced termination and host traps are not ordinary
catchable `Error` effects, and this effect-summary hardening adds no cleanup
guarantee for them beyond the base contract. Whether guest cleanup runs on
panic depends on where the panic happens; see "Panic cleanup scope" below.
Forced termination and host traps cannot promise guest cleanup.

Factory argument failures do not register an incomplete cleanup, but
previously registered cleanups still unwind. Full cleanup-failure
suppression and cross-backend effect-polymorphic admission await separate
proof.

**Effect spelling compatibility:** The verified browser subset presently documents legacy `throws(Error)` and `raises(Error)` effects; the target Java-style `throws Error`/`raises Error` spelling is a separate grammar migration and must be admitted by a real parser before it is claimed executable.

**Explicit source upper bounds (browser compiler hardening):** A top-level
function may declare `throws(Error)`, `raises(Error)`, or both. Once any
explicit exceptional-effect clause is supplied, the declared ordinary
`throws` and escalated `raises` channels are checked as a complete upper
bound for those two effects. For example,
`fnc f(): int throws(Error) { raise Error("x"); }` is rejected
(`E_EFFECT`), including when the undisclosed raise comes from a callee.
A function without any exceptional-effect clause retains inference-only
compatibility; absence of an annotation is **not** a claim of no exceptions.
`panics(Error)` can be parsed and retained but does **not** constitute a
certified no-panic proof: fatal overflow/traps, cancellation and host
termination remain outside this checker.

For the admitted typed sublanguage, let `E` contain independently tracked
`throw` and `raise` effects. The checker iterates a monotone finite
call-graph fixed point to resolve recursive functions. Its relevant
transfer rules are:

- `E(trap e) = E(e) - {throw}`, never removing `raise`.
- `E(try b catch h finally g) = (E(b) - {throw}) ∪ E(g) ∪
  (if throw ∈ E(b) then E(h) else ∅)`.
- `E(call f(args)) = E(f) ∪ ⋃ E(args)`.
- Explicit `return`, `throw`, `raise` and other structurally proven
  terminal exits cut off effects of *following* unreachable statements.
- In the restricted browser profile, `defer`, `recover`, and `finally`
  callback bodies must have no escaping `throw` or `raise`; the extended
  defer/recover target below specifies boundary panic conversion. Factory
  arguments are evaluated separately before callback registration.

These rules are intentionally conservative around conditional reachability
and do not constitute general whole-program proof of the `panic` channel,
suspension, resource-release liveness, or other backends.

**Admission note:** The Rust browser compiler currently supports only
top-level registrations in synchronous free-function bodies, scalar/string
factory captures, and compiler-owned unwind frames. Nested scope,
suspension, actor-supervisor, arbitrary Error subclasses, and transferable
error handles still require separate implementation and conformance tests.
Do not interpret a successful parser check as cross-backend execution parity.

## Registration, cleanup and callback contract

The source-level candidate follows the Java recovery-chain draft:

```atto
fnc load(string id): int {
  recover (|string label| -> |err, c| -> {
    if can_fallback(err) then
      return 7;
    fi
    c.next();
  })(id);

  defer || -> { release_resource(); };
  return may_raise_or_throw(id);
}
```

- A `defer` registers a cleanup **without running it**. Once registered,
  it runs exactly once in reverse registration order on ordinary return,
  uncaught throw, raise, cancellation or scope exit where the runtime can
  safely execute guest cleanup, and on panic only **outside an actor** (see
  "Panic cleanup scope"). Cleanups run on the owning
  task/actor execution context, never on a foreign mailman or I/O thread.
  VM-corrupting abort and OS kill cannot promise cleanup.
- A `recover` registers a recovery callback factory. The factory and
  its explicit capture arguments are evaluated once, at registration;
  its handler is invoked **only while unwinding** a permitted throw or
  raise. It never runs on successful return.
- On unwinding, run the affected scope's registered defers and compiler
  owned resource guards **before** invoking its recover callbacks.
  Inner scopes unwind before outer scopes. `finally` executes once,
  regardless of matching or bypassed ordinary catch.
- Eligible recovery callbacks run LIFO. A callback must either return a
  value compatible with its enclosing callable (`Recovered<T>` result)
  or call terminal `c.next()`, which passes the unchanged pending
  failure to the next eligible callback or outer boundary. There is
  no automatic continuation of the interrupted statement. No callback
  may silently fall through, invoke `c.next()` twice, store/clone/send
  the cursor, or reenter itself when it raises another error.
- The compiler enforces capture ownership, effects, return type, lifetimes
  and cancellation safety. Recovery cursors are compiler-issued one-shot
  non-`Send` values and cannot escape the dynamic recovery invocation.
- A defer/cleanup failure never silently erases a stronger pending
  cause. Keep the original cause and bounded suppressed diagnostics;
  attempt other registered cleanups. Fatal/cancel > panic > raise >
  ordinary throw > success is the precedence order for terminal
  outcomes. In particular, recovery may not convert a panic or
  cancellation to success.
- Await/task boundaries require durable compiler-owned unwind frames
  rather than native thread-local or Java thread-affine handlers.
  Physical child/actor quiescence and ownership/lock retirement are
  prerequisites for releasing an actor arena.

## Extended callback and suspendable unwind target (2026-11-25)

This section supersedes the older **target** restriction on escaping throw/raise
for defer/recover; the historical browser admission restriction remains in force
until the backend proves the new lowering. It does not change the established
ordinary-catch search, explicit recovery binders, or cancellation precedence.

```atto
defer cleanup();
defer count = 2;
defer cleanup;
defer || -> { cleanup(); };
defer (|int foo| -> || -> { stdio.println(foo); })(5);
defer await close_async();
defer count = await get_two();
susp defer { await close_async(); };
susp defer || -> { await close_async(); };
susp recover |err, cursor| -> { await report(err); return 42; };
```

- A block or non-callable-valued statement is delayed in its entirety; an
  explicit lambda, named callable value or statically callable-valued factory
  expression is evaluated once at registration, then invoked at exit. The
  resolved static type decides the distinction, never dynamic inspection.
  Overload or callable/statement ambiguity must diagnose rather than guess.
  Factory evaluation and capture initialization are atomic with respect to
  registration; failure before publication follows ordinary lexical effects.
  To delay a factory invocation itself, put it in an explicit block.
- Cleanup invokes a nullary callable; a recovery callable has the exact
  ErrorView/RecoveryCursor parameters and enclosing result type. Named and
  factory-produced recovery callables obey the same rules. Bare recover
  blocks remain rejected and handler binders must be explicit. A callback
  cannot replace a pending successful return. A recovery callback produces
  a typed fallback only on an eligible failure path.
  Ordinary non-Result statement results may be discarded; fallible Result
  values require explicit handling or explicit discard, never implicit panic.
- An ordinary braced defer is nonsuspending; `susp defer` and `susp recover`
  admit transitive suspension in a suspension-capable context. A braceless
  delayed statement containing an explicit await (including assignment RHS)
  infers suspendable cleanup; a suspendable callable value requires explicit
  `susp`. Registration-time effects are checked independently. Await operand
  typing is unchanged: the example `defer await 42;` is a syntax target,
  not a decision to make integers awaitable. Unsupported effects fail closed.
- An ordinary throw or raise escaping the invoked cleanup/recovery boundary
  becomes a compiler/runtime-authenticated panic. A nested matching handler
  can handle an eligible error before it reaches that boundary. Explicit
  panic and cancellation remain distinct, never caught by ordinary catch,
  trap or recover. The conversion happens before any enclosing ordinary
  catch search for that new failure. Registration-time failures do not use
  this conversion. Preserve the original failure and the new cause.
- Use the existing terminal precedence: host fatal/forced termination >
  cancellation > panic > raise > throw > successful completion. In a
  cancellation unwind a callback panic is retained as supplemental failure
  rather than changing the primary cancellation; this is deliberately
  consistent with the existing contract. The first panic remains primary
  among equally ranked failures. Keep bounded, ordered diagnostic records
  (including overflow count); do not allocate unbounded chains or trust
  host-provided failure tags. Continue remaining safe defers LIFO, once
  each, including nested lexical defers. Panic makes pending recoveries
  ineligible. A failing recover cannot invoke itself or the next handler
  except via an already valid terminal cursor delegation.
- Callback lifetime begins at registration and ends after completion or
  physical retirement. Suspend/resume retains pending outcome, frame,
  resource guards, capture ownership, cancellation and one-shot cursor
  authority. A return expression is evaluated once before cleanup and
  task completion/actor DONE publication occurs only after safe cleanup
  quiescence. No reentrant DATA turn, foreign-thread callback, stale wake
  or incarnation reuse. Reject unsafe borrows/critical locks over await.
  Cancellation shields cleanup within a bounded runtime policy; timeout
  is a failure/retirement path, never fake success or premature free.
- AOT lowering must use typed continuation and unwind state machines, no
  mandatory JIT/reflection. All atto-source.* roles independently report
  positive execution, negative diagnostic/no artifact, unsupported, or
  NOT_EXECUTED. Synchronous and suspendable paths share ordering and
  failure rules; finally retains its existing independently gated profile.

Required additional traces: delayed assignment versus early factory
capture, factory failure with no partial registration, bare await and
assignment await equivalence, return snapshot plus suspended cleanup,
throw/raise escaping cleanup versus locally handled error, pending
throw plus cleanup panic (both identities retained), multiple cleanup
panics (first primary), cancel plus cleanup panic (cancel primary),
recover failure (no next-handler success), cursor delegation across
suspension, nested defers, cancellation/wakeup race, actor generation
fencing, unsafe borrow/lock rejection, and no guest emission for
unsupported forms. The first actual compiler evidence must establish
each observable trace; source-level assertions alone do not establish
support.

## Immutable pending-return invariant (owner-confirmed)

On a normal return (including caret return, early return, task-local return
and successful propagation), evaluate the return expression exactly once
and initialize a compiler-owned, source-inaccessible pending result slot
before running any cleanup for that exit. Neither a defer nor a recover
handler may read or assign this slot, replace its payload, or perform a
nonlocal return that targets the exiting callable. A defer may mutate
otherwise permitted state; rebinding a source local used to compute the
result does not change the already selected result.

Recovery is a distinct failure-only path. A typed recovery result may be
produced only for an eligible unhandled throw or raise when no successful
return is pending. Returning from the recovery callback yields a new typed
fallback outcome, not assignment to an existing successful result. Recovery
never runs on ordinary successful return and cannot turn panic, cancellation
or host fatal failure into success. A cleanup failure may change terminal
control according to the existing failure precedence, but must not silently
replace the pending payload with another successful value. If a cleanup
failure occurs while a successful result is pending, recovery must not
rewrite that successful result into a different successful fallback.

For references and owned aggregates, this is not an implicit deep copy or
a promise of referent immutability. Preserve the selected value/identity
and obey its ownership and aliasing contract. Cleanup must not move, drop,
invalidate, or illegally mutate a returned owned resource or invalidate
the lifetime of a returned reference. Reject an unproved conflict before
code generation. Compiler-generated return storage is not a guest-visible
named return variable, even across suspension and inlined cleanup.

Required regression controls: mutation of the source local after return
evaluation; once-only evaluation and LIFO order; attempted nonlocal return
or result-slot assignment from cleanup; recovery registration skipped on
success; eligible failure returning a typed fallback; attempted recovery
of panic/cancellation; ownership/lifetime conflict with pending result;
and preservation through optimized lowering and serialized IR replay
where applicable. A backend with unimplemented semantics must reject the
unsupported profile, not silently omit cleanup or recovery.

## Mandatory conformance traces

Each row is an **expected future guest trace**, not a passed test.

| Scenario | Expected ordered trace / outcome |
| --- | --- |
| Normal return with two defers | register A, register B, body, B, A; original return value |
| Early return evaluates expression before cleanup | return expression, B, A; snapshotted return value |
| Raise inside a try/catch | body, finally, deferred cleanup, recover; **never catch** |
| Throw handled locally | throw, matching catch, finally, cleanup; **never recover** |
| Throw from a callee with recover, handled by an outer caller | callee defers, caller catch, caller finally; **never callee recover** |
| Throw through nested calls with no matching catch | inner finally/defers, outer defers, recover with original Error |
| Recovery delegates | newest recover calls `c.next()`, then next older recover sees same Error exactly once |
| Recovery declines all callbacks | original error escapes to parent/task supervisor |
| Panic in defer or ordinary code, outside an actor | remaining defers and finally run LIFO; no catch/trap/recover success; original failure escalates |
| Panic inside an actor | **no defer or finally runs**; no catch/trap/recover success; runtime-owned retirement; supervisor CONTROL with original failure |
| Cancel while suspended | no catch/trap/recover success; cleanup/guard retirement once where safe |
| Cleanup raises during an existing throw | stronger failure wins, weaker cause recorded as suppressed |
| Raise or throw with non-Error payload | compile-time type error; no Wasm output |
| Unrecognized tag/host exception/guest OOM | never interpreted as a source Error or recoverable raise |
| Concurrent serial actor messages | recover runs on the single actor turn, not a different mailman thread |
| Nested recovery scopes and repeated failures | per-invocation LIFO chain, no stale cursor reuse or duplicate callbacks |

## Implementation and admission gates

1. Parse and type `defer` / `recover` / `raise` without giving
   unsupported syntax a valid emitted guest. Reserve separate typed
   ordinary and escalated failure tags (never reinterpret Wasm panic traps).
2. Compile cleanup scopes with all early-return, fallthrough, throw,
   raise, cancellation and owned iterator/guard exit edges. Prove
   once-only LIFO order and return-value snapshots on executed guests.
3. Prove dynamic catch-chain precedence over recover; restore original
   Error identity and typed effect while crossing function boundaries.
4. Lower typed recovery callbacks, captures and the bounded one-shot
   cursor. Prove panic/cancel/host-fatal bypass using negative tests.
5. Execute the same fixture sources from native Rust and wasm32 Rust
   compilers and run the resulting guest Wasm; compare observable traces
   with Java/GraalVM and LLVM source compiler artifacts on exact SHAs.
6. Only after those checks and independently reviewed browser-artifact
   promotion may the public playground move these source-only previews
   into its runnable picker.

Cross-reference: the active [Java/GraalVM backend](https://github.com/atto-lang/atto-source.java), [LLVM backend](https://github.com/atto-lang/atto-source.llvm), and [platform conformance](https://github.com/atto-lang/atto-platform-conformance). Earlier design snapshots included an obsolete proposal permitting local panic recovery; **this document explicitly rejects local interception of panic**. The earlier snapshot paths are not published in these canonical repositories, so do not treat them as live documentation or execution evidence.
