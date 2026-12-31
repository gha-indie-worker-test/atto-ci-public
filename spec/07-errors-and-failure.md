# 07 — Errors, Throw, Raise, Panic and Recovery

**Status: DRAFT.** Effect classification is a language-level contract; precise source lowering is not yet uniform across backends.

## Error values

Runtime source provenance and compact, lazy error-site references are specified in [Lazy runtime error references and source provenance v1](../language/lazy-runtime-error-source-references-v1.md). That proposal supplements the error contract; it does not alter error types, payloads, or throw/raise/panic/trap semantics.

`Error` is the built-in nominal base for typed exceptional values and implements the operation-specific `Throwable`, `Raisable` and `Panicable` traits. Under the November 23 target, `throw!`, `raise!` and `panic!` require their respective verified trait; an explicitly conforming non-Error type must preserve nominal identity and payload in an admitted guest error envelope. Until that representation is verified, the existing Error-derived subset is the only supported profile; unsupported cases reject before emission. Bare keywords remain migration aliases. Constructing an error need not eagerly capture a stack trace. Explicit `capture_trace` or equivalent can attach bounded diagnostic context; serialized errors require a versioned JSON/MessagePack/Protobuf surface rather than raw host exception transport.

`Option<T>` and `Result<T,E>` are **ordinary data**, not automatically exceptions. A failed `Result` is not a panic. The [checked unwrap amendment](../language/trap-result-v1.md#checked-unwrap-failures-proposed-november-25-amendment) targets ordinary guest Throw on failed unwrap; historical panic behavior is not the current target.

Checked numerical overflow and zero division are ordinary typed guest throws, with distinct identities and candidate ABI codes 65537/65538; `trap!` catches ordinary throws as Result. See [numeric v1](../language/numeric-semantics-v1.md) and the existing reconciliation for the current target.

## Exceptional control paths

| Effect | Nearest permitted interception | If unhandled |
| --- | --- | --- |
| `throw Error` | Matching `try/catch` in the current callable or any caller | Propagates through callers; at an actor-turn, Task or root boundary it escalates (target: `raise`, then terminal panic per [chapter 13](13-supervisor-hierarchies.md)) |
| `raise Error` | `recover` (semantics PROPOSED, S-52) or privileged recovery scope, not ordinary `catch` | Escalates to panic/failure supervision |
| `panic Error` | Supervisor/runtime control only for an actor; never actor-local ordinary catch | Actor failure + CONTROL notice |
| Cancellation | Structured scheduler cancellation boundary | Cancel enclosing computation/actor per policy |
| Host fatal | No guest reliability guarantee | Host/runtime failure |

An ordinary `throw` is not confined to its lexical block: it propagates up the call chain through every callable whose effect set admits `throws` until a matching `catch` handles it. Escalation happens only when it reaches an actor-turn, Task or root boundary uncaught. The exact escalation chain at that boundary is still S-05. `defer` is cleanup only and never intercepts a raise. The `recover` form that does intercept one has no defined syntax or semantics yet (S-52), and compilers MUST reject it until it does.

`try` handles ordinary throws. `raise` bypasses ordinary catches. `panic` is not swallowed by user `catch` or `trap`. An actor **cannot intercept its own panic** and resume execution. A supervisor may choose a recovery policy for a *new actor incarnation* if the environment remains safe.

For non-actor `main`, an unhandled throw/raise/panic terminates the root guest invocation with a defined non-success outcome and diagnostic subject to host policy; exact process exit code is profile-specific until standardized. An unsafe native fault, OOM or host process kill is outside this promise.

## trap

**December 3 owner amendment:** [trap Option normalization v2](../language/trap-option-normalization-v2.md) applies to both `trap!` and `trap`: a direct outer `Option<T>` normalizes to `Result<T,B>`, where `B` losslessly represents ordinary throws and a distinct nominal absence error. Existing Result-valued operands preserve their payloads and existing Result identity. Older Option-preserving evidence is historical, not proof of the new rule.

**Decided 2026-11-17 (owner): `trap` yields `Result`, and never wraps a `Result` twice.** This replaces the earlier `Option`-returning contract and settles the conflict this section used to record. The historical `caller-trap-parity/v1` Option manifest is legacy evidence, **not the canonical oracle**. The canonical trap expression may call a declared throwing function, catches its ordinary escaping throw and yields `Result`; it never catches `raise`, `panic` or cancellation.

`trap expression` evaluates `expression` exactly once and catches only **ordinary escaping throws**:

| Operand type | `trap` type | Normal completion | Caught ordinary throw |
| --- | --- | --- | --- |
| `T` (neither outer `Result` nor outer `Option`) | `Result<T, Error>` | `Ok(v)` | `Err(Error)` |
| `Option<T>` or `T?` | `Result<T, Error>` (ordinary Error profile) | `Some(v)` → `Ok(v)`; `None` → `Err(absence)` | `Err(original Error)` |
| `Result<T, E>` | `Result<T, E \| Error>`, or `Result<T, E>` when `E` already accepts `Error` | the value itself; its own `Err(E)` passes through unchanged | `Err(Error)` |

- **No double wrapping.** An existing outer `Result` is not wrapped in a second `Result`; deliberately nested success payloads remain intact. A widened error type `E | Error` never narrows back to `E` implicitly.
- **Single-layer Option normalization.** A direct outer Option is normalized once; an Option inside an existing Result, another Option payload, or another container remains ordinary data. Void remains `Result<void, Error>`. None conversion does not invoke ordinary throw handlers. Explicit Option preservation is targeted by v2; its spelling is provisional.
- **Caught guest error identity is preserved.** Preserve the original nominal type, payload and identity inside the admitted domain. Only crossing a diagnostic/host boundary requires separately governed bounded printable metadata; never expose raw host exception objects, pointers or unverified cause chains.
- **`trap fnc`** callables have the same call type. An async or scheduled trap boundary settles its Future with it: `Future<Result<T, Error>>`.
- **`trap await f`** spans the suspension. Whether `f` is already complete or suspends first, its ordinary failure becomes `Err(Error)`. `await trap f` is a type error, because `trap f` is not a Future.
- **Bypass.** `panic`, `raise`, cancellation, forced termination and VM-fatal failures bypass `trap`. Checked unwrap failure follows the separate ordinary-Throw amendment; it is not authorization to catch panic.

```atto
val Result<Config, Error> loaded = trap parse_or_throw(text)
val Result<int, String | Error> id = trap checked_id(raw)   // checked_id(): Result<int, String>
```

**Historical backend status (2026-11-17; not v2 evidence):**
- **Java/GraalVM:** implements this contract (oreslang-source.java #3165).
- **LLVM:** lowers only pure-integer `trap` operands, still as `Option<int>`.
- **.NET:** lowers only pure-integer `trap` operands, still as `Option<int>`.

LLVM and .NET must move to `Result<_, Error>`, or reject `trap` with a diagnostic. They must not keep producing `Option`.

## Canonical deferred cleanup and recovery syntax

Ordinary cleanup canonically uses `defer { ... };`; `defer _ -> { ... };`
and the existing `defer || -> { ... };` are admitted equivalent
zero-argument forms. An explicit capture factory is also accepted:

```atto
defer (|int v| -> _ -> {
    stdio.println(v);
})(5);
```

The factory evaluates its arguments exactly once at registration. The
deferred body executes later during supported scope exit/unwind paths.
`_ ->` is nullary **only in this cleanup context** and is not a wildcard
single-argument handler.

A recovery handler has **two explicitly bound capabilities**:

```atto
recover |err, cursor| -> {
    stdio.println(err.message);
    return 42;
};

// Equivalent explicit annotation:
recover |ErrorView err, RecoveryCursor cursor| -> {
    cursor.next();
};
```

`err: ErrorView` is a read-only, non-escaping compiler-issued view over the
pending original Error; initially `err.message: string` and
`err.is_raise: bool` are readable. It is not a first-class object, and
cannot be cloned, sent, returned, captured or kept beyond the handler.
`cursor: RecoveryCursor` is a non-escaping one-shot, terminal delegation
capability: `cursor.next()` passes the identical pending failure to the
next eligible registered recovery callback. Recovery callbacks must either
return a result compatible with the enclosing callable or delegate; they
cannot resume the failed statement.

An existing explicit-capture recovery factory remains accepted:
`recover (|int fallback| -> |err, cursor| -> { return fallback; })(5);`.
A bare `recover { ... }` is intentionally rejected to keep exceptional
handling explicit. An escaping ordinary `throw` must give all caller
`catch` and `trap` boundaries precedence before any recovery callback
runs; `raise` bypasses ordinary catch/trap; `panic` and cancellation
bypass recovery entirely.

**Cleanup and recovery hardening (browser profile):** The compiler-issued
`ErrorView` and `RecoveryCursor` binder names are reserved throughout the
recovery handler body, including nested branches. The checker computes
separate *escaping ordinary throw* and *escaping raise* effects through typed
calls by a convergent recursive call-graph fixed point. `catch (Error e)`
subtracts ordinary throws originating in its protected body, while effect
analysis still includes exceptional behavior of the catch handler and
`finally`. `trap expression` subtracts ordinary throws from its operand;
neither ordinary catch nor trap can intercept raise or panic. Thus a helper
that locally handles its own throw may be called from `defer`, `recover`,
or `finally`, while a helper with an escaping throw/raise remains rejected
in this restricted browser profile. A registered recover does not erase a function's inferred effects,
since an outer caller's catch/trap still has precedence. Conservative
overapproximation remains for unreachable paths; full CFG-sensitive
effect inference and actor/async parity are not established.
A factory argument that fails before registration cannot leave a partially
registered cleanup; earlier registered cleanup executes according to the
normal unwind contract. Fatal/forced termination still has no absolute
cleanup guarantee.

**Declared effects are checked upper bounds in the browser profile:**
if a function signature supplies one or more `throws(Error)`,
`raises(Error)` or `panics(Error)` clauses, its omitted *throw/raise*
channels must not escape its typed body, including indirectly through
function calls. Thus a declared `throws(Error)` without `raises(Error)`
does not authorize an unhandled raise. Unannotated functions retain
inferred-effect compatibility. The compiler also excludes error paths
after proven terminal exits and excludes catch-handler effects when its
protected region provably cannot throw. The ordinary throw/raise analysis
uses a monotone call-graph fixed point and rejects mismatched contracts
with a positioned `E_EFFECT` diagnostic before guest emission.

`panics(Error)` is accepted as syntax and retained as metadata but is
**not yet a machine-checked guarantee**: fatal traps, overflow, allocation
failures, cancellation and supervisor failures must be handled by the
separate runtime/actor proof. A successful static throw/raise check is
never evidence that a function cannot panic.

**Current admission limitation:** the Rust browser slice restricts
registrations to synchronous top-level function bodies and factory captures
to scalar/string values. This section defines intended language semantics;
it does not assert actor/async/Java/LLVM parity. See the normative candidate
in `atto-spec/language/defer-recover-unwind-v1.md`.

**Extended target (2026-11-25):** [Deferred cleanup and recovery chains](../language/defer-recover-unwind-v1.md#extended-callback-and-suspendable-unwind-target-2026-11-25) defines delayed single statements, named/nullary callbacks, explicit bound factories, braceless await, `susp defer` and `susp recover`. A throw/raise escaping an invoked defer/recover callback converts to panic at that boundary, preserving the original pending cause and bounded supplemental diagnostics. A failure during registration is an ordinary lexical effect, not a cleanup panic. Existing restricted browser rejection of escaping callback effects remains until the new target is implemented and verified. Explicit recovery binders, caller catch/trap precedence, non-recoverability of panic/cancellation, and cancellation precedence are unchanged. The existing `finally` profile remains independently gated. No backend support is implied.

## Cleanup and effect precedence

`defer` runs in last-in-first-out order exactly once on admitted normal and exceptional unwind paths. `finally` runs once after a try/catch outcome. Cleanup failure must not demote a stronger panic/raise/cancellation to success; suppressed diagnostics preserve secondary failures. A cleanup callback cannot bypass an actor's CONTROL escalation policy.

The intended precedence is host fatal / forced termination, cancellation, panic, raise, ordinary throw, normal return. Precedence selects the **primary** outcome; it never deletes a lower one. In particular, a panic raised during cancellation unwind MUST still be recorded as a suppressed failure and reach the owning supervisor on CONTROL with its origin intact, so a buggy cleanup path cannot be hidden by the cancellation that triggered it. An implementation must prove its unwind and resource release semantics on the relevant compiler/runtime, including suspended continuations and actor retirement.

## Supervisor failure contract

A failed actor emits a bounded authenticated terminal notice with actor ID, parent ID, generation, error category and sanitized diagnostic. CONTROL delivery bypasses a full DATA mailbox and does not execute user supervisor code on the failing worker. It is bounded, generation-checked and at-most-once terminal publication. Independent actors remain runnable when the host/runtime can safely isolate the failing actor. A grandchild panic is handled by its **immediate** supervisor; escalation requires a new, generation-fenced failure receipt for the child supervisor itself, not relaying an untrusted grandchild token. See [hierarchy, escalation and restart](13-supervisor-hierarchies.md).

Stack exhaustion is an actor failure, not a host fatal error, on any path that runs untrusted actors. See [runtime guarantees](18-runtime-guarantees.md).

No specification sentence means JVM virtual machine corruption, unsafe FFI, native memory corruption, or OS process death is recoverable.
