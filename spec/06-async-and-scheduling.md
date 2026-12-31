# 06 — Asynchrony, Structured Tasks, Channels and Scheduling

**Status: DRAFT.** These are source and runtime semantics; a specific thread topology is a separately verified deployment property.

The deduplicated CONT/FV/HUNGRY/ASYNC requirements register — priorities, backend-runtime maintenance pricing, and the host-native delegation policy — is [proposals/continuation-runtime-requirements-v1.md](../proposals/continuation-runtime-requirements-v1.md), with a machine-readable conformance projection in `conformance/continuation-runtime-requirements-v1.json`.

## Future, Task and await

A `Future<T>` is an asynchronously settling value/observation; a `Task<T>` is a lightweight structured computation with cancellation, ownership and a result. They are not interchangeable by implicit flattening. `await` suspends the current logical computation; it is **not** permission to block one OS worker per pending operation.

```atto
val response = await client.get_text(url)
val parsed = parse_response(response)?
```

The intended `nb` Task block form (pending source-to-execution admission) is:

```atto
let Task<int> work = nb {
  return compute()
}

val result = await work
```

Inside an `nb { }` block, `return` completes **the Task**, not the enclosing callable, and postfix `?` likewise exits the Task body ([chapter 02](02-types-and-patterns.md)).

`do nb { ... }` explicitly discards a Task handle but not its supervision obligation. A Task has a structured parent, may be cancelled, and must not capture mutable actor state or escaping stack borrows. `await task` joins its result and consumes the handle ([chapter 04](04-ownership-and-memory.md)); a Task is not an actor and has no default mailbox.

For a detached `do nb` Task (TARGET, S-51): its parent scope MUST NOT complete (and an actor turn's owned resources MUST NOT retire) until the detached Task has settled or been cancelled and fenced. An unhandled throw, raise or panic in a detached Task is delivered to the parent scope as that scope's own failure, under the same precedence as [chapter 07](07-errors-and-failure.md). It is never silently dropped, and it is never turned into success because nobody kept the handle.

## TaskFuture and inline task target

The [typed task contract](../language/typed-task-payload-sync-v1.md) and [TaskFuture control contract](../language/task-future-control-v1.md) refine historical task spellings: independently scheduled `task<T>` produces `TaskFuture<T>`, with one ownership-consuming result projection to `Future<T>`; `sync task<T>` produces T inline on the caller thread, with no fabricated child. The historical `nb` task spelling above is separately versioned migration syntax. A potentially migrating inline continuation must reject; never park a carrier to implement same-thread execution. All retirement and ownership gates remain mandatory. This is a target, not portable guest evidence.

## Channels, select and backpressure

### Channel wait modes and result discard

**December 14 language-owner target (implementation not certified).** Channel
waiting mode and successful result disposition are independent. Plain reads and
writes may cooperatively suspend the logical caller, never park a carrier.
The contiguous token `nb!` explicitly admits a non-suspending asynchronous
channel operation; it may remain pending. It is not a one-shot `try` operation.

| Form | Consumed result | Discarded statement |
| --- | --- | --- |
| `readch ch`, `<< ch` | T | void, may suspend |
| `writech ch, value`, `ch << value`, `value >> ch` | void | void, may suspend |
| `nb! readch ch`, `nb! (<< ch)` | Future<T> | void, no suspension |
| `nb! writech ch, value`, `nb! (ch << value)`, `nb! (value >> ch)` | Future<void> | void, no suspension |
| `do readch ch` | void | void, may suspend; discard successful payload |
| `do writech ch, value` | void | void, may suspend |
| `try readch ch` | Option<T> | no pending registration |
| `try writech ch, value` | TryWriteResult<T> | no pending registration |

`nb!` also applies to the directional channel transfer forms:
`nb! (sink << source)` and `nb! (source >> sink)`. The proposed transfer
contract is a continuous ordered drain through source closure, subject to
destination backpressure; `sink << (<< source)` transfers one value instead. The atomic
reservation/commit refinement must preserve committed ownership even on
cancellation, and may not dequeue a source value then lose it on a full sink.
Closing the source does not close the sink. Preserve the historical directional
binding grammar and distinguish a channel-valued payload from a transfer:
ambiguous overloads must diagnose rather than guess. Bare `nb` channel
operations are legacy migration spellings, not the new canonical grammar.
`nb! select` is not an alias for Future-first select.

For `task` and `nb!`, a discarded standalone expression has type void and
starts required supervised work; `await` of a discarded result has type void
and waits for completion. A consumed await yields T; explicit handle capture
retains the typed asynchronous result. Existing TaskFuture ownership and
explicit Future projection rules remain applicable to captured task handles
until that ABI is reconciled; do not silently flatten TaskFuture. A result is
consumed in arguments and returns as well as assignments. Typecheck the body
and preserve side effects, destructors and failures even when eliminating
result storage. Explicit checked Result/Option outcomes requiring handling are
not silently erased: retain the mandatory error/EOF disposition contract.
The existing `do task` spelling remains a compatibility form of supervised
discard; this amendment does not change `sync task`. Do not confuse a discarded handle with cancellation or daemon
status. No ordinary function acquires a hidden suspension merely by starting
required asynchronous work.

Lowering may use an immediate fast path, a bounded pending descriptor or a
channel pump without a separately scheduled task or materialized Future.
Register required pending work atomically with scope admission; scope
settlement and normal process exit must wait for required descendants and
physical retirement. Preserve error/supervisor delivery, cancellation and
output draining even when the result object is elided. A never-closed source
can keep a required pump alive; report its waiting scope and source location.
Quota exhaustion must fail without suspending or silently dropping work.

Channel operations must type-check capability and payload, and evaluate operands
once in source order. Cancellation before commit leaves channel contents
unchanged, releases reservations exactly once and returns/drops owned values
according to the checked ownership contract. Committed transfers never roll
back. Capacity zero means rendezvous; close settles pending operations without
losing buffered data. A continuous pump must have bounded in-flight storage,
fairness budgets and exactly-once settlement. Guest code must never run in
producer/reactor callbacks. No escaping stack borrow or live critical-write
loan may be captured across asynchronous waits. Backends lacking safe lowering
must reject before emission, not park a carrier.

### Directional channel shorthand (target)

The [directional I/O contract](../language/io-direction-shorthand-v1.md)
governs checked one-value bind/read/write forms; integer shifts use triple-angle
operators. The new channel-to-channel transfer target above requires separate
type-directed admission, ownership, backpressure and execution evidence.
See [prefix/postfix read contracts](../language/postfix-channel-read-expression-v1.md).

### Conformance gates

- Exact parse/typecheck/guest execution of plain, `nb!`, `try` and `do`
  forms for ready, empty, full and capacity-zero channels; both command and
  parenthesized intrinsic forms
- Prove suspension releases scheduler carriers and resumes under the original
  execution context; nested `suspends` frames and actor-owned continuations
- Concurrent writers/readers, select arbitration, strict one-commit semantics,
  payload ownership transfer and no phantom delivery on failure
- Cancellation versus admission, closing/teardown versus resume, quota
  exhaustion and fairness under adversarial schedules
- Reject unsafe untracked discard and suspend-across-critical-loan; verify required void operations, completion-only await, both transfer directions, and root-scope retirement;
  preserve legacy integer-shift behavior only in its explicitly selected migration profile
- Record backend-specific fixture and CI run links; parser-only acceptance
  never counts as runtime parity

**Verified Java/JVM baseline (2026-11-17):** `atto-source.java`
PR [#3170](https://github.com/atto-lang/atto-source.java/pull/3170)
at exact head `9ba62afe639e1e431ab4f6d3e34a18c4cb137a8d` admits
`do readch/writech` via the existing cooperative SourceTask channel path.
An alternate private token-free CI mirror verified all 315 production-source
blob SHAs and three relevant test files (319 pinned paths including `pom.xml`).
[Run #44201622299](https://github.com/quaestor-ledger-test/atto-ci/actions/runs/44201622299)
passed 14 JVM guest/channel tests (6 new, 8 existing) with zero
failures, errors or skips. The production compiler change is **in review,
not merged**; the run was focused rather than full-repository, Native Image
AOT or multi-backend conformance. Channel `<<`/`>>` I/O statements (`sink << value;`, `source >> val name;`,
`val name << source;`) are implemented on Java (atto-source.java 12ded133d8, desugared
to exactly `writech`/`readch`); LLVM and .NET reject them before code emission.

### Static select: expression versus procedural statement (TARGET)

> **Language-owner decision (2026-12-14): Future-first selection.** This supersedes the December 13 statement-position implicit wait and earlier blocking procedural select. Selection is eager; only explicit await may suspend the caller. This is a normative target, not a claim of implementation or guest parity.

| Form | Result and control boundary |
| --- | --- |
| `select<T> { ... }` or inferred `select` | `Future<T>`; starts eager selection without suspending the caller |
| `await select<T> { ... }` in value position | `T`; waits cooperatively for successful completion |
| `await select<T> { ... };` in statement position | Waits for completion; discards the successful result, never an unhandled error |
| `select<void> { ... }` | `Future<void>`; completion tracked without a value |
| `await select<void> { ... }` | Waits for completion without a value |
| `do select { ... }` | Non-suspending supervised procedural selection; no caller-facing Future |
| `try select { ... }` | `Option<T>`; one immediate probe; None on a miss, with no pending registration |
| Bare unused `select` | Reject accidental Future discard; use explicit await or do |
| `nb select` / `do nb select` | Retired; reject with migration diagnostic |
| `do try select` | Not admitted |

Both brace and over/end delimiters use the same wait-mode semantics. Eager
selection does not mean eager execution of losing channel operations. Only
the committed arm executes. Detached procedural selection must not return,
break or continue into the initiating frame; a local arm exit is allowed
subject to the checked procedural rules. No detached error may disappear:
route terminal failure through the existing actor/task supervision contract.
Captured values must satisfy the lifetime, ownership and scheduler-lane
rules before registration. An unimplemented form fails closed.

Value arms use the existing slim arrow and common result type T; explicit
type arguments check the result, not the channel payload or Future wrapper.
No implicit flattening or implicit await. Preserve the existing restriction
on suspending deferred value arms; directly awaited in-place arms have
their separately checked suspension effects. Fusion must preserve whichever
arm execution context the source form admits.

For standalone await select, use completion-only lowering when safe.
The result slot, boxing, copying or pure unused materialization may be
elided only if the optimized and ordinary wait-and-discard paths preserve
the same effects, faults, ownership transfers, destructor timing, wakeup,
fairness, cancellation and supervision behavior. A potentially throwing
constructor, observable destructor, or mandatory checked outcome cannot
be optimized away. A directly awaited selection may avoid allocating a
Future object if its identity, lifetime and effects are unobservable.

```atto
const Future<int> pending = select<int> {
  when readch updates: int value -> value * 2
};
const int doubled = await pending;

await select<int> {
  when readch updates: int value -> value,
  default: -> 0
};
```

Only the enclosing select specifies its wait mode and policy; do not perform
independent eager read/write operations to form an arm. Both delimiters preserve
identical control and arbitration semantics. A static selection has at least
one arm and at most one default, last; executable arm arrows are slim
`->`, never `=>` or repeated arrows. `among` is not part of the current
Java delimiter contract. Legacy arrowless arms are compatibility syntax. Contextual `case` follows the select-arm-policy amendment below.

Dynamic `select from cases` returns a selected outcome (or a corresponding
Future/probe outcome). Reject `do select from cases` and `do nb select from
cases`: silently discarding the outcome could discard an admitted message.

Select operands evaluate once in source order; only one arm commits, losing
read/write arms have no channel effect, and only the winning arm runs.
Observation of an already-started Future does not undo its producer's effects.
Cancellation before commit detaches all waiters; cancellation after commit
must not roll back transferred ownership. Deferred guest code must run on its
own authorized scheduler lane, not inline on an I/O completion thread.
Actor stop/restart fences late continuations by generation and must settle
tracked results exactly once. Cleanup and non-escaping ownership remain
mandatory through suspension, return, failure and cancellation. Default
dispatch must not register a waiter; explicit priority/random and default fair
selection require backend-specific conformance tests.

Historical Java implementations and branches may retain superseded blocking
bare statements, blocking do-select and nb spellings. They are migration
evidence only; do not merge historical parser/runtime files wholesale.
Require exact-head guest execution, negative parser/type/ownership fixtures,
return/defer and actor STOP races, native AOT and formatter round-trip proof.
Backends without checked lowering must reject unsupported forms before code
emission. Host runtime tests alone do not establish source parity.

### Dynamic selection plans (TARGET, proposed hardening)

| Form | Proposed result and control boundary |
| --- | --- |
| `select [policy] from plan` | Future<R>; returns without logically suspending the caller |
| `await select [policy] from plan` | R; ordinary cooperative await |
| `nb select [policy] from plan` | Proposed rejection, consistent with the later static value-form decision; no alias |
| `try select [policy] from plan` | Option<R>; immediate probe; no pending waiters on a miss |

R is the selection result, not the payload of an arbitrarily chosen
channel. Preserve the existing ordinal result for immutable plans; a
keyed dynamic plan needs a typed result with stable key, ordinal within
the captured snapshot and structural version. Exact public type names
and generic arguments for heterogeneous payloads remain a separate
decision. Do not silently unwrap or flatten Option or Future values
when migrating old source; reject incompatible bindings. The target
table is not a claim of backend implementation. Empty-plan, all-closed
and default-only outcomes must receive common explicit diagnostics or
result contracts before cross-backend promotion; never spin on an
impossible selection.

**Plan vs invocation.** A reusable plan owns inert case descriptors,
not live registrations, a winner, a continuation or a cancellation
token. Evaluate and validate operands once per construction or mutation.
Snapshot ordered keys and descriptors at selection invocation; replacing
or deleting a key cannot retarget a pending selection. Copy input
containers without retaining mutable aliases; retained keys must have
stable immutable value identity. Validate ownership, domain and
capability constraints before any effectful arm commits, including
after a channel changes capability. Failed mutations cannot change
keys, descriptors, version or cursor. A successful structural mutation
publishes one new version without wraparound. Bound plan size and
pending registrations independently, including retained snapshots.

**Arbitration.** All cases compete for one commit in the authoritative
channel/Future coordinator. A successful read or write is irrevocable;
losers must not consume, enqueue or transfer ownership. Duplicate
channel/Future cases cannot create multiple commits. FAIR credit is
generation-local and advances only on committed non-default winners;
an immediate miss, failure before commit, default or cancellation
before commit does not advance it. Same-generation concurrent
selections observe authoritative FAIR state at arbitration, not a
private stale creation-time cursor. A late old-generation winner
cannot overwrite the newer generation's cursor. FIRST preserves
captured order, RANDOM uses the backend's admitted random policy.

**Lifetime and effects.** Registration and cleanup are bounded by the
owning task/actor/tenant. Stop, cancellation and generation retirement
revoke losing waiters exactly once, prevent stale guest callbacks and release logical quotas at the
appropriate settlement boundary; physical debt remains charged until
actual retirement. Cancellation after commit cannot roll back
the committed channel operation. Retained descriptors cannot capture
lexical borrows or unrepeatable move-only write payloads; no implicit
cross-domain transfer of a plan or captured capability. Do not cancel
a shared Future producer merely because its select listener lost.
An unawaited Future requires tracked ownership; no detached discard.
Static value select already registers eagerly at evaluation. Dynamic
plans propose the same eager registration boundary, subject to explicit
review of the dynamic extension. Repeated-await semantics for affine
results remain unresolved; no choice may change the invocation snapshot
or allow double commitment. No OS-thread parking or guest execution on
producer/reactor threads.

**Optimization.** Reuse immutable versioned descriptors and proven
loop-invariant expressions; never reuse live waiters or completion
authority across invocations. Measure allocations, retained bytes,
registration latency and fairness on actual guest runs. Layout choices
(AoS, SoA, slabs) are not observable language ABI. Cache invalidation
must respect actor/tenant generation and hot reload.

A cache may own one descriptor reference for the current generation and
share that immutable descriptor block across arbitrarily many independently
admitted invocations. Structural mutation invalidates the cache, not any
in-flight reference; retired generations retain independent FAIR state.
Release the generation and descriptor storage only after its final owner
retires. No recycled storage address is a valid completion identity: retain
an invocation-specific non-reusable token or checked generation until late
callbacks cannot observe recycled state. Quota accounting counts pending
invocations even when they share one descriptor block. Admission failure
must not consume data, increment pending accounting or change FAIR credit.
A normal winner, cancellation, timeout, actor STOP and failed registration
must converge on one retirement transition. Cancellation and commit compete
at the same linearization boundary; only the winning transition may release
its resources. Benchmark cache hits separately from mutation, and measure
whole-runtime task/Future/result allocations separately from descriptor
allocation. A zero-copy descriptor path is not a zero-allocation runtime
claim.

**Promotion gate.** Require compiled guest positive and negative
fixtures for list/map construction, stable keys under replace/remove,
same/old-generation overlapping FAIR operations, duplicate cases,
rendezvous, cancellation before/after commit, close/drain, dropped
Future, stale actor generation, quota rollback, capability changes
and no implicit await. Check exact source head/tree, actual executed
compiler and guest steps, native AOT where applicable, and independent
review. Unsupported variants fail closed before code emission; a
host-only model or zero-step CI does not certify guest behavior.

The [select arm policies v1 amendment](../language/select-arm-policies-v1.md) adopts contextual `ready`, `once`, `case`, and `when` as the source target. It supersedes the legacy-only status of `case` for select arms; bare `ready`, `case`, and `when` are equivalent, while `once` carries a persistent commit limit. The amendment defines bounded rolling rate limits and atomic receive combinations without altering the enclosing wait mode, result type or counted selection contract. Compiler admission remains independently gated; unsupported policies must reject before code emission.

### Typed selection (TARGET) and counted selection (PROPOSED)

Explicit `select<T>` checks each reachable value arm against the result
parameter T, not a channel payload or Future wrapper. Exactly one type
argument, ordinary nested generic parsing, no implicit unwrap or flattening.
The static-select rules above take precedence: no `nb select` alias, and a
bare Future-producing selection has nonsuspending value arms. Counted-plan
semantics remain separately gated.
Counted selection and optional continuous selection remain separate targets
in [counted select v1](../language/counted-select-v1.md); an exact finite
count returns `Future<Array<T>>`, not a scalar even when the count is one.

### Callable await, channels and actor boundaries (TARGET)

```atto
const int v = await || -> 33;
const fnc work = await ch.receive();
const fnc other = << ch;
const fnc third << ch;
```

Awaiting a zero-argument callable invokes it once and yields its result;
receiving a callable does not invoke it. These three receive spellings
denote the same operation (independent reads if all are executed).
Require equivalent types, checked outcomes, suspension effects,
cancellation and ownership. A plain integer is not made awaitable by
this rule; callable argument binding and returned-Future flattening need
explicit type rules.

Ordinary channels may carry transfer-safe callable values; discourage
with a suppressible lint, not a blanket prohibition. Reject unsafe
captures. Actor mailbox channels and any cross-actor channel transport
must reject callable payloads transitively, including erased, boxed,
nested and bound method values. Ownership transfer cannot waive this
restriction. Runtime boundary checks must fail closed when static
information is unavailable.

### Spawn and suspension effects (TARGET)

Bare spawn may suspend during allocation/admission. Awaited spawn must
provide complete actor readiness information; the proposed readiness
fence includes successful init, identity, mailbox, generation and
supervisor association, without exposing private state. Failure,
cancellation and restart races need explicit terminal semantics.

Track suspension transitively through calls, channel operations and
cleanup, rather than scanning for await tokens. Preserve checked
suspends contexts, loan fences, actor scheduling policy and AOT lowering.
Critical acquisition, generator yield, rt cooperate and scope-exit
cleanup have distinct effects; unresolved policy must not be treated as
confirmed syntax changes. Existing readch/writech are not deprecated by
this correction.

### Required evidence

Compile and execute the same positive/negative source fixtures across
Java, LLVM, .NET, Wasm, JS, Rust, Forge, Cranelift and applicable
self-hosted/realtime/HDL profiles. Unsupported features must reject before
artifact publication. Include ready/pending select, one winner and losing
data, cancel/commit races, actor restart, callable invocation once,
receive-only callable, nested/erased mailbox rejection, unsafe capture,
spawn init failure, suspend-across-loan negatives and AOT. Record exact
head/root tree, executed build/test steps and guest output. Host-only
oracles are supplementary. Zero-step CI is not evidence.

`process.stdout` / `stderr` / `stdin` and `stdio.out` / `err` / `in` are channel-style standard streams by design; `stdio.in.stream()` and `Observable.from_ch(stdio.in)` are target adapters. Network stream framing and backpressure are part of the contract, not consequences of merely using a Channel type.

The [immediate channel probe target](27-channel-immediate-probes.md) replaces the historical Boolean guest-write probe with a typed recoverable ownership result; `try readch` remains `Option<T>` with closed/drained failure. This is a target, not cross-backend proof.

## Scheduling guarantees

- Actor DATA turns and Task continuations use bounded scheduling, cancellation fencing, and **cooperative reductions/time budgets**.
- `rt cooperate` is a fairness checkpoint; compiler-inserted checkpoints for loops and expensive operations are desirable. A watchdog may detect noncooperation, but cannot guarantee safe preemption in arbitrary native code.
- Ordinary actors permit concurrent guest turns subject to verified state loans and bounded scheduler capacity. Conflicting access to the same region is excluded by `critical-read`/`critical-write`; `define serial actor` additionally permits at most one active guest turn. See [chapter 22](22-concurrency-and-shared-ownership.md).
- CONTROL wakeups must have reserved scheduling capacity without starving ordinary DATA.
- Actor logical affinity is not equivalent to OS CPU pinning. Affinity spill and work stealing must preserve safety and progress.
- `await` of I/O must not execute guest code inside a reactor or completion callback.

## Worker pools and boot topology

The runtime **design goal** is a minimal bootstrap: the calling thread plus a lazily populated shared pool. It starts with 2 carriers on a multicore host and 1 on a single CPU, and grows on demand up to `clamp(cpus, 2, 10)` carriers per memory space unless explicitly configured. `--single-threaded` forces 1. Isolated/private and untrusted pools are **populated lazily** on first eligible work; creating an actor in an empty pool arranges at least one worker in that domain when needed. **There is no dedicated reactor thread by default.** Poll ownership is a temporary role of one idle carrier per domain (the keeper), which blocks in the poller with the next timer deadline as timeout ([runtime control loop v1](../language/runtime-control-loop-v1.md) §6). A dedicated reactor or timer thread is permitted only as an explicit, observable profile and counts against the domain thread budget (decisions D3 and D7, accepted 2026-11-29).

This is **not a portable guarantee of exactly two process threads**: JVM, CLR, GC, JIT, host embedders and OS runtimes can create internal threads. Task capacity, actor count and worker count are independent. Pool sizes must respect detected processor/cgroup budgets where feasible and use bounded admission rather than spawning one OS thread per actor. Real-time profiles may require preallocation instead of lazy workers.

## Asynchronous-only I/O

Normal hosted I/O returns `Future<T>` or another explicit asynchronous result and is driven by kernel readiness/completion rather than blocking an actor worker. Canonical standard-library async operations carry **no** `_async` suffix. An `_async`-suffixed name MAY exist only as a compatibility alias that denotes exactly the same operation and type as its unsuffixed name; two different operations MUST NOT differ only by that suffix. If a *source-level blocking convenience* exists, its name must end in `_blocking` and it still suspends the logical task instead of parking an actor carrier. Native syscall semantics must be verified separately; moving a blocking syscall to a worker thread is not equivalent to genuine nonblocking I/O.

## Failure and cancellation

Cancellation is a structured control effect, not a normal `throw` to be swallowed by `catch`. It must release owned message slots, wake waiters, settle or fence Futures and Tasks exactly once, run eligible cleanup, and delay resource reclamation until native operations physically retire. This includes timer, socket, channel and actor shutdown races.


## Pull/push reactive admission target

[Reactive admission](23-pull-push-and-lazy-collections.md) separates synchronous pull, demand-controlled push, one-shot Future receipts and graph pipes. Terminal choices are irrevocable and physical ACK debt remains charged after logical termination.


## Browser carrier mapping

A [browser tenant Worker](23-browser-compiler-profile.md) can host multiple actors but must keep separate actor memories and bounded continuations. TaskFuture and inline task contracts remain independently gated.
