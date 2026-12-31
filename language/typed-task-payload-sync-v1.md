# Typed task payloads, `sync` reservation and scoped ownership v1


> **December 14 amendment:** Regular `task { ... };` in discarded statement
> position and standalone `await task { ... };` are void at the usage boundary;
> infer and check the body payload normally. Bare discard has the existing
> supervised `do task` obligation; awaited discard waits for completion.
> Elide successful result storage/handle allocation only where effects, checked
> outcomes, destructor timing, supervision, ownership and physical retirement
> remain equivalent. Captured expressions retain principal `TaskFuture<T>`
> and the existing affine projection; `sync task` is unchanged.
> See [chapter 06](../spec/06-async-and-scheduling.md).

**Status: normative TARGET proposal, NOT compiler/backend guest certification (2026-11-21).** This adds task-specific typing and spelling rules without weakening `susp`, implicit argument borrowing, ownership, `using` cleanup, or TenantVM isolation. An unimplemented compiler MUST reject before emitting a guest artifact.

## Grammar and type judgment

```ebnf
task_expr         = "task", [ "<", task_payload_type, ">" ], task_body ;
task_body         = "{", { statement }, "}" ;
joined_task_expr  = "await", task_expr ;
inline_task_expr  = "sync", task_expr ;
discard_task_stmt = "do", "task", [ "<", task_payload_type, ">" ], task_body, [ ";" ] ;
discard_inline_stmt = "do", "sync", "task", [ "<", "void", ">" ], task_body, [ ";" ] ;
task_payload_type = type_ref ;  // includes void and Future<U>
```

`sync` is a **reserved whole-word keyword**. It is not a legal identifier, generic parameter, field, method, package alias or user-defined type, and must not match identifier prefixes like `synchronize`. It has **no bare sync-block, host-thread blocking, mutex, or implicit-I/O meaning**. The `task` word may remain contextual outside this grammar for migration compatibility, but any matching `task<...> { ... }` or `task { ... }` must parse as the task construct or fail closed, never silently become comparison expressions.

`task<T> { body }` declares **the payload T**. Its principal expression type is **`TaskFuture<T>`**, which can be ownership-consumingly projected to `Future<T>` for legacy result-only assignments. It is not T and does not auto-flatten nested Futures. `task<Future<T>>` explicitly yields `TaskFuture<Future<T>>`, and one await produces `Future<T>`. An inferred `task { body }` infers T from all reachable return paths; a contextual expected `TaskFuture<T>` or `Future<T>` can supply T without inventing coercions. Control, `get_ready()`, `cancel_task()`, `cooperate()`, owned receipt splitting and migration are specified in [task-future-control-v1.md](task-future-control-v1.md). For an unprovable or contradictory result, reject with `E_TASK_RETURN_INFER` / `E_TASK_RETURN_TYPE`. All non-void body paths must return T. `task<void>` may only return without a value. For a spawned `task<T>`, body `return` exits its independent child task. For `sync task<T>`, body `return` exits only the inline lexical body, runs its local cleanup, yields T to the caller and does **not** return from the enclosing callable.

```atto
pub susp fnc example(): int {
  val TaskFuture<int> pending = task<int> { return 42; };
  val int result = await pending;
  val int also = sync task<int> { return 0; };
  return result + also;
}
```

`await task<T> { body }` spawns an independently scheduled cancellable child and joins it in a `susp` caller. `sync task<T> { body }` runs the body and its cleanup inline on the calling thread and yields T before the next parent statement. It creates no independent TaskId, Future, worker-pool dispatch, or task admission. It can cooperate at checkpoints that resume the inline scope on the same thread. If the result is an existing `Future<U>`, the enclosing `susp` caller may await it after the inline scope returns.

`do task<T> { body }` schedules an independently supervised child whose result is discarded and whose lifetime remains owned by TaskScope. **`do sync task<void> { body }`** instead executes a **void** body inline, without creating a child Future. `do sync task { body }` is equivalent to the inferred-void form; a value-returning body is invalid. An explicit `do sync task<T>` with any `T` other than `void` is **E_TASK_RETURN_TYPE**, even when the result would otherwise be discarded. A body `return expr;` is likewise **E_TASK_RETURN_TYPE**; plain `return;` exits the lexical inline body. To produce a value, use ordinary `sync task<T> { return expr; }` as an expression without `do`. A void inline task in **standalone statement position** MUST use the `do` prefix: `sync task {};` and `sync task<void> {};` are invalid standalone statements (`E_SYNTAX`), while `do sync task {};` and `do sync task<void> {};` are valid. An inline value expression must be used in a value context rather than implicitly discarded. `do sync task` MUST NOT be normalized into `do task`: removing `sync` changes ordering, cancellation ownership, borrowing and scheduling. Both `do` statements have type void, but `do task<T>` alone may discard a nonvoid spawned task's result.

The existing lexical `block { ... }` is NOT redefined to spawn work by this v1 change. Its prior proposal to alias `do task` conflicts with a current sequential block grammar and requires an explicit, separately reviewed migration. Ordinary `{ ... }` remains a lexical sequential block.

## Inline execution and logical TaskId (normative 2026-11-20)

A regular `task<T>` creates an independently scheduled child returning `TaskFuture<T>`; it MAY run on the caller's OS worker and does not imply allocating a new OS thread. `await task<T>` joins such a child. In contrast, `sync task<T>` enters a nested **lexical** scope on the caller's **existing logical TaskId**. The inline body starts before the next parent statement, cannot execute independently in parallel with its caller and returns T only after its local cleanup has completed. It does not allocate a child TaskId, Future, separate cancellation handle or scheduler admission ticket. The body can have a distinct local call/cleanup frame without being an independently schedulable task.

**Thread semantics** keep the caller's current carrier for entry, execution, cleanup and return from `sync task`. `rt cooperate` may give other work a turn and resume this inline scope on the calling thread. An `await` or other effect that lacks a same-thread continuation proof receives `E_SYNC_TASK_SUSPEND`, even inside a `susp` callable. The compiler must not park a carrier to simulate this guarantee. A scheduled child can suspend cooperatively and resume on an available worker. A later suspension in the surrounding callable may also change its carrier.

Prove that the inline body's transitive effects and cleanup preserve its thread. Inline bodies may use ordinary scoped read and mutable loans from the caller with normal exclusivity and lifetime checking. Apply the existing safe-point loan rules even when `rt cooperate` retains the thread. Under a synchronous `MutexLease`, `RwLock` or actor critical-state guard, require proof that calls and cleanup cannot suspend, yield, escape or spawn an unsafe guard capture.

**Cancellation/cleanup:** The inline scope inherits its caller's cancellation token, TenantVM, actor, capability budget and ownership domain; it does not introduce a separate `Future.cancel()` target. Cancellation/throw/raise/timeout unwinds its nested `using` and `defer` obligations exactly once, LIFO, before its caller can finish. Any independent `task<U>` spawned **within** the inline scope remains a real supervised child that must physically retire before the relevant TaskScope storage can be reclaimed. Cancelling an inline scope is the caller's cancellation, not a forged child cancellation capability.

**Required MIR distinction:** `task` / `await task` / `do task` use `TaskSpawn` with join or discard; `sync task` / `do sync task` use `InlineTaskEnter` / `InlineTaskExit` plus local cleanup, without `TaskSpawn`, `TaskJoin` of a fabricated child or Future allocation. Every supported backend must preserve that identity, ordering, no-dispatch, borrowing and cancellation semantics; absent actual typed lowering, reject `E_UNSUPPORTED` before guest artifact emission.

## Task frames, shared storage and suspension

**Normative decision: distinct logical task frames, shared lexical TaskScope, optional proven physical stack coallocation.** A child `task<T>` is a separately schedulable computation, not a nested call running on the parent's raw stack by definition. It has its own program counter, task-local variables, return slot, cancellation state, and suspension/exception cleanup state. It shares the parent's **structured task scope**, not unrestricted read/write access to its activation record. A `TaskFuture<T>` owns separate affine task-control and result-observation rights; its projected `Future<T>` result receipt is **not** a pointer to a parent's stack slot.

The specification MUST NOT require a fresh native thread or dedicated stack allocation per task. A backend MAY use stackless coroutine frames, segmented stacks, guarded stacks, arenas, or stack allocation/coallocation of an independent task frame **as a nonobservable optimization**, if compiler and runtime jointly prove all of the following:

1. **Independent continuation and reentrancy:** any child that can suspend, be rescheduled, or run in parallel must retain its own live locals/PC and cannot reuse an active parent's mutable activation slots. Parent suspension, reentrant calls, nested tasks and recursion must not clobber child state. If a child can move between carriers, all live state and synchronization must remain valid across migration.
2. **Lifetime and escape:** physical stack placement is permitted only while the complete descendant lifetime is bounded by the storage's lifetime. The storage cannot be popped, overwritten, unmapped, or recycled before **physical** child retirement, including cancellation/throw/raise/panic races. If escape/suspension proof fails, allocate an independent continuation in the same tenant's checked arena (or reject before producing a guest artifact). A bare `Future<T>` or `TaskFuture<T>` return does not silently extend a parent's stack lifetime. Any explicit future escape or scope transfer needs a separate, proven ownership and supervision contract.
3. **Capture and aliasing:** the child can only see explicitly or compiler-verified captured values with independent ownership, safe copies, or certified scope-bounded loans. No raw parent-frame aliases are implied. A shared readonly loan requires the appropriate cross-carrier thread-safety/immutability proof (e.g. `Sync` when tasks may run on multiple carriers); concurrent writers or parent writes under a child loan are rejected. An exclusively borrowed capture needs a separately certified exclusive-loan profile and cannot be inferred from `sync`.
4. **Effects:** `await task<T>` uses an independent child `TaskSpawn` followed by `TaskJoin`. `sync task<T>` uses inline `InlineTaskEnter` / `InlineTaskExit` on the **same logical TaskId** and cannot independently run in parallel with the parent. `do task<T>` spawns; `do sync task<void>` is a void-only inline statement. A live pure inline task may use ordinary verified lexical borrows from its parent, whereas independently scheduled tasks must satisfy cross-carrier capture/Send proofs. Potentially suspending inline bodies must prove same-thread continuation and satisfy the caller's suspension-safe borrow/stack rules and cannot run under a synchronous critical lease. An independently scheduled child may migrate after suspension; inline sync task requires same-thread continuation proof and never parks the carrier.
5. **Retirement and quotas:** the TaskScope owns admitted children until terminal acknowledgment/quiescence. Scope exit on normal return, cancellation or error must not release borrowed frame storage until descendants have physically stopped; it must remain non-parking for scheduler carriers. All task frames, retained stacks/segments and nested scopes are tenant-accounted and bounded by quotas, stack/recursion limits and admission control. Exhaustion fails in a specified, rollback-safe way; stack overflow must not corrupt an adjacent tenant's memory. Cooperative cancellation alone is not proof of retirement.

An optimizer MAY eliminate a child frame or inline execution only when it proves equivalence in externally observable effects: scheduling/cooperation requirements, cancellation, supervision/error reporting, ownership, ordering and TaskScope retirement still hold. **Shared physical storage is an optimization, never a language-visible promise.** A backend with no safe continuation/scope-lifetime implementation MUST reject task execution instead of borrowing a live parent stack unsafely.

Example (conceptual physical layouts, both must produce the same guest behavior):

```text
parent TaskScope
  parent frame (locals, return state)
    + child A logical frame -> Future<int>
    + child B logical frame -> Future<int>

allowed: separate checked coroutine frames in a tenant arena
allowed: compiler-proven coallocated frames with valid lifetime and no slot overlap
invalid: both tasks executing through one mutable parent stack frame
invalid: popping parent frame while a borrowed child still runs
```

## Mandatory cancellation semantics (target v1)

**Every admitted Atto task is cancellable**, including tasks whose `TaskFuture<T>` handle is discarded by `do task`. Cancellation is a structured, tenant-bounded control operation, **not** a `Future<T>` payload, a Go-style detached goroutine, a forced OS-thread kill, or permission to reclaim live frame storage early. Unimplemented backends MUST reject guest admission rather than silently ignoring cancellation.

### Surface API and outcome

* An owned `TaskFuture<T>` exposes canonical `cancel_task(): void` (with deprecated `.cancel()` on the same task-control capability). This nonblocking, idempotent operation **requests** cancellation of its task and descendants, without consuming its single-use result receipt. The task-origin `Future<T>.cancel()` spelling remains a statically provenance-checked compatibility alias as specified in [task-future-control-v1.md](task-future-control-v1.md), not a universal method on unrelated futures. Calling it on a previously requested or already terminal task is harmless; it does **not** imply the child has stopped. There is no implicit `await`, return of `T`, or privilege elevation.
* `await future` joins the task and yields its `T` **only on success**. A cancelled task instead delivers the distinct built-in `TaskCancelled` terminal control outcome. It never fabricates a `T`, silently converts cancellation into `Ok(T)`, or calls an unhandled cancellation an actor `panic`. An awaiter may explicitly handle cancellation; otherwise the cancellation propagates as a cancellation outcome through its task's scope, not as a successful return. `sync task<T>` instead executes on the calling logical task without a Future, observes its caller cancellation state, unwinds its lexical resources, and cannot be cancelled with a separate child handle. Task failure remains distinct from cancellation.
* `TaskCancelled` is an `Error`-compatible typed cancellation outcome for explicit handling, but **its propagation is not equivalent to an arbitrary user `throw`/unhandled `raise` escalating to actor panic**. The runtime preserves the separate terminal cause. A cancelled parent cannot clear its own cancellation merely by catching or trapping an awaited child outcome. Explicit cancellation shielding/reparenting is **not** in this v1 contract.
* A `TaskFuture<T>` (or projected `Future<T>` result receipt) is **not** a detached execution permit. Dropping it or saying `do task` does not remove its child from TaskScope, stop error supervision, or disable scope cancellation. Only an authorized owner of the Future or owning TaskScope may request cancellation; a guest cannot forge handles or cancel another tenant's task.
* `cancel_task()` (or the proven legacy `cancel()` alias) may be called from a non-`susp` context because it never joins or parks a carrier. Waiting for retirement via `await` requires a suspension-capable context. Calling `cancel()` is **not** evidence of successful cleanup.
* **Scope-exit effect gate:** if a callable may exit with unfinished child tasks, the implicit cancellation-and-retirement join is a suspension effect. Its enclosing callable MUST be `susp` (or prove all descendants already physically retired on every path); a non-`susp` callable must reject a potentially live child with `E_EFFECT`, not park a scheduler thread while leaving scope. A cancellation request alone does not satisfy this proof.
* Calling legacy `.cancel()` on a receiver without statically proven task-cancellation authority is `E_TASK_CANCEL_TARGET`; using its `void` result as a value is `E_TASK_CANCEL_TYPE`. Calling `.cancel_task()` or `.cooperate()` without `TaskFuture<T>` control authority is `E_TASK_CONTROL_TARGET`, and using either `void` result as a value is `E_TASK_CONTROL_TYPE`. These failures produce no guest artifact. Neither a matching method name on an arbitrary object nor a host Promise callback may silently substitute for the task cancellation capability.

```atto
pub susp fnc main(): int {
  val TaskFuture<int> worker = task<int> { return 42; };
  worker.cancel_task();        // nonblocking request, does not consume worker
  // await worker: either int 42 if completion won, or TaskCancelled if cancel won
  return 0;               // scope must still retire the child safely
}
```

### State machine, race ordering and physical retirement

1. Task admission is fenced against parent-scope cancellation. A child admitted before cancellation is registered exactly once in TaskScope; otherwise admission fails and owned captures are rolled back without executing the child. No child may be admitted after that scope enters cancelling.
2. The logical states include `pending`, `running`, `cancel_requested`, `cancelling`, and **terminal** `succeeded` / `failed` / `cancelled`. The first atomic terminal claim wins. An already committed successful result remains successful even if `cancel()` arrives later; a cancellation accepted before terminal commitment must prevent any later user-level successful commit once its cancellation safe-point/control handoff has won. Repeated cancellation requests do not duplicate completion, callbacks or cleanup.
3. Cancellation is **transitive and downward** across nested TaskScopes, including `do task` children. On ordinary lexical scope exit, any unfinished child is first cancelled and physically joined before parent return can finish; explicit awaits remain the way to obtain successful child values. Cancelling one child does not automatically cancel healthy siblings or the parent; failure/supervisor policy is separately specified. A parent may not report physical retirement until its descendants and their registered cleanup/notifications have physically retired.
4. Compiler/runtime cancellation safe points MUST cover task start, every suspension (`await`, any potentially suspending operation **inside** `sync task`, channel/select/timer and cancellable I/O), cooperative loop/backedge budgets and bounded blocking host operations. Pending timers, I/O and channel waits must have a wake/revoke path that cannot strand a cancelled task indefinitely; callback/admission races need generation or one-shot fencing. Runtime must check cancellation before committing an admitted operation if required by its protocol.
5. Once cancellation is observed, the task unwinds through `defer`, `using`, lock/lease releases and other cleanup **exactly once**, under a bounded, non-privilege-escalating cleanup policy. Cancellation must not cause cleanup to be skipped or permit a synchronous critical lease to straddle suspension. A cleanup failure is recorded and can withhold safe-retirement certification; cancellation must not masquerade as successful cleanup.
6. **Request, logical completion and physical quiescence are distinct.** A scheduler must not recycle a child continuation, scoped loan, shared physical stack storage, actor lease, host handle or tenant memory until no executing code/callback/registered finalizer can still access it, with terminal publication correctly ordered after the applicable retirement barrier. A timeout or unresponsive task is **not** successful cancellation; keep ownership fenced/retained, escalate through supervisor/tenant quarantine or terminate a genuinely isolated execution domain. Never unsafely kill a native OS thread or free shared memory used by a running task.
7. Untrusted guest code needs compiler-inserted cooperation/fuel checks, bounded loop admission, watchdogs and quotas. A backend unable to enforce reliable cancellation of untrusted loops or host operations in its advertised profile MUST reject that profile or isolate it in a genuinely revocable domain; it cannot claim guaranteed bounded cancellation merely because a boolean flag exists. Runtime cancellation cannot confer ambient I/O or cross-tenant access.
8. Cancellation, success and failure must be distinguishable in typed MIR, runtime ABI, tracing/receipts and conformance checks. `TaskSpawn`, `TaskCancelRequest`, `TaskJoin`, `TaskScopeCancel` and `TaskPhysicalRetire` need verified ownership and state transitions; `cancel()` cannot be optimized away or turned into unconditional success.

A useful interoperability invariant is **cancel request != cancelled terminal outcome != proof of physical retirement**. This remains true when two tasks are coallocated in a shared physical stack segment.

## Cancellation and scoped lock/lease cleanup — mandatory ordering

A task that is canceled MUST attempt to release **every lock and scoped resource that it actually acquired**, regardless of whether the request came from `Future.cancel()`, TaskScope exit, timeout, actor shutdown, or a parent cancellation. This includes `MutexLease<T>`, `RwLock` read/write leases, actor critical-state guards, channel registration tickets, timer/I/O waits, `using` resources and `defer` cleanup. Exact once means one cleanup per successful acquisition, not one cleanup per cancellation request. A failed or never-granted acquisition has **no live guard** to drop; it must cancel its waiter instead.

Lock state has three distinct checkpoints: **queued waiter**, **granted but not yet entered**, and **active critical lease**. Requesting cancellation removes a queued waiter or revokes an unclaimed grant atomically with any handoff, without producing a guard. An active critical lease **MUST NOT** be forcibly unlocked or handed to a successor while the holder can still access protected memory. Instead mark cancellation requested, make the running task observe a bounded safe point, then unwind its lexical `using` / `defer` stack, release each active lease **in reverse acquisition order**, and only then admit a lock successor. Repeated `cancel()` requests must not repeat release or wake a stale waiter.

A task blocked waiting for a lock must be woken by cancellation without parking an OS/scheduler carrier. A task executing inside a synchronous critical lease cannot `await`, `select`, yield, reenter an unknown-effect callable, or run an unbounded uncooperative loop. A cancellation request does **not** force it to suspend inside the lease; the compiler/runtime must insert bounded cooperation at legal checkpoints or use a genuinely isolated revocable domain for untrusted code. If the holder is uncooperative or a cleanup fails, retain the lock/tenant resource fenced and report `CLEANUP_FAILED` / `NOT_PHYSICALLY_RETIRED`; never claim successful cancellation or grant another task unsafe access.

On parent TaskScope exit, first request cancellation of unfinished descendants and abort their pending waits; unwind the parent's local guards **before any join that could depend on those guards**, then nonparkingly wait for physical child retirement. Retain captured owners and TaskScope storage until that join completes. On child termination, cleanup releases its own guards before it publishes its physically-retired terminal outcome. A parent waiting with a live guard is rejected at compile time, including any hidden `sync task` or implicit await.

A cleanup failure must not skip the remaining independent cleanup obligations or erase the original cancellation/failure cause. The runtime must retain both error identities, quarantine any unreleased permit/handle, and prevent new grants on that resource until a privileged supervisor proves safe recovery. Hard isolate termination requires host-owned finalization and cannot promise execution of guest `defer`; teardown still must fence handles, invalidate generations, cancel waiters and avoid reopening a protected resource while untrusted code might still be running.

**Proof gates:** typed MIR must represent `TaskCancelRequest`, `TaskCancelObserved`, `LockGrant`, `LockEnter`, `GuardRelease`, `TaskScopeChildRetired` and `TaskPhysicalRetire` as distinguishable effects with independently enumerated normal/throw/raise/panic/cancel/timeout exit paths. The compiler must reject missing, duplicate, reordered, aliased, escaped or suspension-crossing guard releases before generating a guest artifact. Source-only path verifiers and host waiter models are useful regression oracles, **not** evidence of guest runtime lifecycle safety. Link the scoped-lock contract in atto-spec #125 and the mutex host model in atto-source.rs #416; do not relabel their source-only tests as compiled task support.

## Ownership, borrows and scoped lifetime

Independent `task<T>` / `await task<T>` / `do task<T>` lower to typed `TaskSpawn` with join/discard as appropriate. Inline `sync task<T>` / `do sync task<void>` instead lower to `InlineTaskEnter` / `InlineTaskExit` and local cleanup; they MUST NOT allocate a Future or independently scheduled TaskId. The numbered child-capture rules below apply to *spawned* task forms; inline lexical scopes instead use normal lexical borrowing, with suspension-safe lifetime proof whenever the body can suspend:
1. Evaluate task capture expressions exactly once at submission, in source order. A child task has its own logical continuation frame (physical frame storage may be safely coallocated as specified above) and a verified task scope. A captured independent owned value requires explicit `take!` and a transitive, compiler-proven `Send` witness; a value copied into the child requires `Copy + Send` and a distinct valid owned child slot. No implicit move, clone, sharing, or capability grant is inferred from task syntax.
2. `borrow!` or implicit argument borrowing never becomes an owned `Send` task capture. A scoped, immutable borrowed capture may be admitted ONLY with an exact compiler-bound TaskScope region and runtime-guaranteed physical descendant quiescence before the lender can be moved/dropped; lacking that proof, reject `E_TASK_BORROW_ESCAPE`. Mutable task captures, overlapping exclusive loans and returning a borrowed captured object beyond the owner lifetime are rejected unless a separately certified exclusivity/lifetime profile proves them.
3. At `await` or **at a suspension inside** `sync task`, live ordinary loans must have a proven suspension-safe continuation lifetime and pinning/layout policy or be rejected with `E_SUSPEND_WITH_LIVE_LOAN`; synchronous critical lock/state leases may not span suspension. `do task` does not evade these checks for its child and does not retain unsupervised stack references.
4. A `TaskFuture<T>` handle has separately tracked affine task-control and result-observation rights as defined by the runtime contract; `get_ready()` moves the one result right into `Future<T>`, while `cancel_task()` and `cooperate()` remain available on the task-control half. Observing the result may not implicitly transfer T twice. Awaiting exactly one future layer preserves an inner Future. Discard cannot bypass supervisor error reporting.
5. Parent scope return, throw, raise, cancellation, timeout, actor teardown and TenantVM termination must cancel/join or otherwise physically retire all task descendants before recycling borrowed storage. Failed admission must roll back ownership transfer, without losing an owner or double-dropping it. Cleanup is exactly once where the termination model permits it.
6. Actor-owned tasks remain in their own tenant's authorized scheduler/TenantVM. No ambient I/O/socket, actor-heap alias, cross-tenant capability or supervisor CONTROL queue access is obtained by task creation or `sync`. An untrusted guest cannot forge an owned Future, continuation, runtime schedule ticket or proof marker. Fail closed on unknown IR facts, non-Send graphs, pin-domain uncertainty, FFI, missing tenant grants, or unknown lifecycle fences.

## TaskFuture control interface (2026-11-21 refinement)

The normative [TaskFuture control and cooperation contract](task-future-control-v1.md) refines the original result-only Future typing in this document: ordinary `task<T>` now has principal type `TaskFuture<T>`, `get_ready()` exposes a single-owned `Future<T>` result receipt, `cancel_task()` requests cancellation, and `cooperate()` requests a future legal scheduler yield by the target child. `await t` consumes the owned result right of `TaskFuture<T>` just as `await t.get_ready()` does; the two forms are alternatives, not two independent results. The existing `Future<T>` assignment and provably task-origin `.cancel()` calls remain versioned compatibility paths. This target change does not certify any compiler's implementation.

## Formatter rules

The formatter MUST preserve `sync task<T> { B }` and `do sync task<void> { B }` (or omitted type parameter for inferred void) as inline execution constructs. It must not silently retype `do sync task<int>` into void, which is a syntax/type error. It MUST NOT rewrite `do sync task` to `do task`, `sync task` to `await task`, or erase `sync`. It MUST NOT rewrite `block` into `do task`, change the generic payload, drop `await`, or alter source maps, comments and effects. Canonical formatting must remain idempotent and parse/effect equivalent. Release-level equivalence requires compiled guest comparison.

## Awaiting inline results and runtime binding forms (2026-11-21 hardening)

`await` is **type-directed**: it requires its operand's **static type** to be `Future<U>` and consumes exactly one Future layer. It does not inspect the source spelling and does not add an implicit join to a value. Thus `await task<T> { B }` is valid and yields T after independently spawning a child, whereas `await sync task<int> { return 42; }` is **E_AWAIT_TYPE** (the inline expression already has type `int`, not `Future<int>`). Treating the latter as a redundant, silently ignored `await` would mask incorrect typing and effect checks. The compiler must reject it before guest code generation.

**Exception (not redundant):** `await sync task<Future<int>> { return task<int> { return 42; }; }` is valid in a `susp` caller, and yields `int`: the inline body returns a **real spawned child Future**; the outer `await` joins that Future. No implicit flattening occurs. `sync task<Future<int>>` alone yields `Future<int>`, not `int`. If an inline body's transitive operations suspend, the enclosing caller requires `susp` and the compiler must prove same-thread continuation; otherwise reject E_SYNC_TASK_SUSPEND, regardless of the result type.

The local declaration qualifier is orthogonal. Under `local-binding-mutability-v1.md` and `compile-time-constants-v1.md`, a local `const` initializer MUST be evaluable at compile time. Creating an asynchronous `task<T>`, awaiting it, or executing `sync task<T>` is a runtime computation and cannot satisfy `const` even when the body simply returns a literal. Use runtime-immutable `val Future<T>` / `val T` (or `let` when rebinding is intended). Neither the literal-returning scalar backend subset nor whole-program full AOT makes a runtime task a constexpr initializer. Compilers must reject `const Future<int> x = task<int> { return 42; };` and `const int x = sync task<int> { return 42; };` as non-constexpr initializers, without silently changing `const` into `val`.

An unannotated `task {}` whose body has no value-returning paths infers the `void` payload and yields `TaskFuture<void>`; `task { return 42; }` instead infers `TaskFuture<int>`. The same inference applies to supervised `do task {}` (discarded `TaskFuture<void>`), but not to `do sync task` with a non-void return, which remains prohibited. Contextual expected types cannot make a missing non-void return valid. An empty `task<int> {}` or `sync task<int> {}` cannot return an `int` and is **E_TASK_RETURN_TYPE** on the missing non-void return path. Empty `task<void> {}`, `do task<void> {}`, `sync task<void> {}` in a void value context, and `do sync task<void> {}` are void bodies. In **standalone statement position**, the void inline form still needs `do`. The `do task<void>` statement has no observable Future result, but **still spawns a structured, supervised child**, and scope-exit cancellation/physical retirement remain mandatory; an unsupported backend may not implement it as a no-op.

The compiler must retain the distinct typed MIR shapes: `TaskSpawn` (+ `TaskJoin` for `await`, discard registration for `do`) versus `InlineTaskEnter/Exit` (no child). For an `await sync task<Future<T>>`, MIR contains inline entry/exit, then `TaskJoin` of the **returned** Future, never an invented Future for the inline body. Missing async runtime or effect/ownership proof must fail closed.

## Positive and negative matrix (target)

| Source form | Expected |
| --- | --- |
| `val TaskFuture<int> t = task<int> { return 42; };` | task handle with control and unique result receipt |
| `val int result = await t.get_ready();` | int after one join; unique receipt consumed |
| `t.cooperate();` | void bounded scheduler hint to child; not forced preemption |
| `t.cancel_task();` | void cancellation request; not proof of terminal cancellation |
| `val Future<int> r = t.get_ready(); t.cooperate(); val int x = await r;` | valid, result split and task control retained |
| `val int x = t.get_ready();` | E_TASK_RETURN_TYPE; get_ready returns Future<int> |
| `await t.cooperate();` | E_AWAIT_TYPE; cooperation returns void |
| `t.get_ready(); t.get_ready();` | E_TASK_RESULT_CONSUMED; no duplicated result rights |
| `val int x = await sync task<int> { return 42; };` | E_AWAIT_TYPE; awaited operand is int, no guest artifact |
| `val int x = await sync task<Future<int>> { return task<int> { return 42; }; };` | int, join returned Future only, susp caller |
| `const Future<int> x = task<int> { return 42; };` | E_CONST (non-constexpr runtime initializer), no guest artifact |
| `const int x = sync task<int> { return 42; };` | E_CONST (non-constexpr runtime initializer), no guest artifact |
| `val Future<int> x = task<int> {};` | E_TASK_RETURN_TYPE, missing non-void return, no artifact |
| `val int x = sync task<int> {};` | E_TASK_RETURN_TYPE, missing non-void return, no artifact |
| `do task<void> {};` | void statement; structured child spawn with TaskScope lifecycle |
| `val TaskFuture<void> f = task {}; await f;` | TaskFuture<void> inferred from empty body; explicit await yields void |
| `val TaskFuture<int> f = task { return 42; };` | TaskFuture<int> inferred from valued return |
| `do task {};` | inferred void; independently scheduled supervised child with scope ownership |
| `val TaskFuture<int> x = task<int> { return 42; };` | TaskFuture<int>, independently scheduled child control + result rights |
| `val int x = await task<int> { return 42; };` | int, susp context |
| `val int x = sync task<int> { return 42; };` | int, inline; no independent spawn; pure body can run in non-susp caller |
| `do task<int> { return 42; };` | supervised spawn, void statement |
| `do sync task<void> { return; };` | inline void execution; no child TaskId or Future |
| `do sync task { };` | inferred void inline execution |
| `sync task {};` as standalone statement | E_SYNTAX; use `do sync task {};` for void task statements |
| `do sync task<int> { return 42; };` | E_TASK_RETURN_TYPE; do-inline must be void; no artifact |
| `do sync task { return 42; };` | E_TASK_RETURN_TYPE; cannot infer nonvoid in do-inline; no artifact |
| `val Future<Future<int>> x = task<Future<int>> { return task<int> { return 42; }; };` | nested Future preserved |
| `val int x = task<int> { return 42; };` | E_TASK_RETURN_TYPE |
| `val Future<int> x = await task<int> { return 42; };` | E_TASK_RETURN_TYPE |
| `task<int> { return "wrong"; }` | E_TASK_RETURN_TYPE |
| `task<int> { return; }` | E_TASK_RETURN_TYPE |
| non-suspending `sync task<int> { return 42; }` in non-susp fnc | valid inline T (if profile implemented) |
| `val sync = 1;` | E_RESERVED |
| child moves borrowed parent owner or holds ordinary loan across await | E_BORROW_CONFLICT / E_TASK_BORROW_ESCAPE / E_SUSPEND_WITH_LIVE_LOAN |
| child crosses tenant boundary without an authorized channel/capability | E_TENANT_BOUNDARY |
| `pending.cancel(); await pending;` | cancel request then success **or** `TaskCancelled` according to terminal race; never speculative `T` |
| `pending.cancel(); pending.cancel();` | idempotent; one cancellation request state, no double cleanup |
| cancellation before child admission | no child execution; capture rollback and no escaped loan |
| cancellation of parent with live `do task` and nested task | transitive cancellation and physical descendant quiescence before scope retirement |
| plain `Future<T>.cancel()` on an unsupported backend | E_UNSUPPORTED / no guest artifact; never a silent no-op |
| `val int x = pending.cancel();` | E_TASK_CANCEL_TYPE / no guest artifact |
| `val int x = 1; x.cancel();` | E_TASK_CANCEL_TARGET / no guest artifact |
| non-`susp` parent exits with potentially live `do task` | E_EFFECT / no guest artifact; cannot park to retire |


Verification: check tokens, parser AST equivalence, effects, typed MIR, ownership path, formatter round-trip and negative no-artifact diagnostics. Then run actual .atto guest fixtures on each backend, with exact source SHA/tree, toolchain and meaningful successful steps. Host-only Rust/Node model tests do not certify a compiler. Status for every backend begins NOT_EXECUTED until independent evidence proves otherwise.

## Dependencies / compatibility

This contract refines `susp-effect-shorthand-v1`, `implicit-argument-borrow-v1`, `ownership-vocabulary-v1`, `scoped-resource-timeout-v1` and the explicit nested Future rule. Inspect the existing Rust async source integration, Java Task implementation and candidate Mutex #125 before claiming readiness. Do not merge divergent TaskScope/capture implementations without ownership and effect reconciliation.


## Candidate refinement: minimal task captures, pure bodies and cancellation cost (2026-12-05)

This is a proposed refinement, not new accepted grammar or implementation evidence. It composes with [closure placement](closure-placement-u32-v1.md), [escape analysis](escape-analysis-v1.md), [inferred effects](unified-inferred-effects-v1.md), [noalloc/nocopy](noalloc-nocopy-guarantees-v1.md) and [TaskFuture control](task-future-control-v1.md). No change to task result, ownership, supervisor or cancellation authority.

### Capture and effect checking

* For every task and closure, after name resolution and before placement, compute the exact typed free-variable set, including nested closures, indirect calls, cleanup/defer and exceptional paths. Capture only bindings actually required; retain their checked ownership mode and lifetime, not the enclosing frame, actor receiver, module object, or entire lexical environment. Preserve evaluation and destructor effects even when removing an unused environment field.
* Candidate syntax `pure task<T> { ... }` (and `pure sync task<T> { ... }`) would constrain the **body**, not claim that independent scheduling, result publication or cancellation has no effects. It may read explicit immutable inputs or checked immutable value captures; it must reject ambient mutable reads, actor state, I/O, unknown effects and hidden authority, including transitive calls, nested callbacks and cleanup. A readonly binding is not proof of a deeply immutable referent. Do not reinterpret existing `pure` callable syntax or introduce a new capture-list grammar here. Existing `nlex` remains the strict lexical capture barrier, where admitted; purity and lexical closure are separate obligations.
* Example target only: `val TaskFuture<int> t = pure task<int> { return twice(input); };` where `twice` is a checked pure callable and `input` is a proven immutable scalar snapshot. A mutable actor receiver or a captured capability cannot be made legal by a pure annotation, boxing or copying a pointer. A compiler without the task modifier must reject it before emission, not erase the modifier. Canonical modifier ordering and stable diagnostics require parser/formatter agreement.
* Pure computation still observes scheduler cancellation through trusted control checkpoints, not guest-visible ambient reads. It is neither constant evaluation, guaranteed nonallocation nor a proof of bounded work. No optimization may erase cancellation polls, quota charging, deterministic cleanup or supervisor accounting. For explicit zero-allocation guarantees use the separate checked `@noalloc` contract; a pooled allocation is still an admission under that contract.

### Fast paths and placement

| Checked form | Preferred representation |
| --- | --- |
| Capture-free nonescaping callable | Static code reference or direct call; no environment allocation |
| Small nonsuspending nonescaping captured callable or inline task | Registers, hidden typed parameters or stack; scalar replacement when identity and cleanup permit |
| Independently scheduled child with complete scope/pin/quiescence proof | Distinct logical frame in reserved scope-owned storage, never a reusable caller activation slot |
| Live values across suspension or carrier migration | Compact typed continuation; spill only live values with valid provenance |
| Escaping owned environment | Caller destination or actor-owned region when legal; otherwise checked owned storage |
| Unknown proof or invalid borrow | Conservative legal storage or compile rejection; never promote an invalid reference |

Ordinary scheduled tasks are not silently converted to sync tasks because they are pure, capture-free or immediately awaited. A child must retain its independent scheduling, cancellation and result/control semantics. Scope-region reclamation requires exact physical retirement, all callbacks and cleanup obligations settled, and all loans discharged. Cancellation request, result readiness and physical retirement are separate events.

### Cancellation hot path and benchmark gates

* Common running-task polling should use bounded, cheap, task-local state where a memory-model refinement proves the poll contract; authoritative admission, reparent, result commit and graph retirement remain separately serialized/validated. A hint is not a proof of active authority or whole-subtree cancellation. A lock-free hint must not miss a required checkpoint, authorize a post-cancel admission, bypass reason publication or change observable graph ordering. Audit weak-memory behavior, generation reuse and cancellation between readiness and resumption. No callback under graph/scheduler locks.
* Insert legal polls at loop backedges, bounded reductions, call/continuation boundaries and waits, including pure loops after inlining, vectorization and optimization. Preserve guard non-yield rules and prove the maximum work between legal checkpoints; report cancellation latency distribution separately from guard/FFI intervals without bounded guarantees.
* Benchmark direct calls, capture-free and scalar capture inline closures, sync task, spawn/join, spawn/cancel before start, running cancellation, waiting cancellation, and scope exit with borrowed captures. Run optimized and baseline versions against identical source/inputs. Report p50/p95/p99 latency, tasks/sec, guest allocation count and bytes, host allocations separately, peak live continuation bytes, queue contention, poll interval and cancellation-to-physical-retirement latency. Include multiworker saturation, nested tasks, error paths and callback storms; missing counters are NOT_MEASURED. Do not set portable nanosecond claims without hardware/profile evidence.
* Require emitted IR/machine-code placement evidence, actual guest execution, negative no-artifact cases, allocation instrumentation and scheduler/ownership stress. Include dead captures, transitive nested capture, shadowing, mutation through aliases, unknown foreign effects, use-after-move, cancel-vs-return, stale wake, cleanup failure, discarded handles, pinned scoped borrow and parent return under outstanding callback debt. Compare both Java/GraalVM and native LLVM first, then every supported compiler profile; report unsupported paths separately. HDL requires a separate synthesis proof.

The bounded [reference checker](../formal/check-task-capture-cancellation-placement-v1.mjs) explores one child, up to two callbacks, an abstract poll budget of two work units, cancellation and exact cleanup before reclaim. It chooses a conservative candidate ordering in which cancellation observed before result commitment wins; already committed success is unchanged. This is not a claim of wall-clock liveness, multi-child or weak-memory proof, compiler capture-analysis correctness, actual stack allocation, or backend refinement. A full proof must connect the abstract transitions to compiler-generated checkpoints, actual scheduler/continuation code, callback revocation, and scope/loan identity.

### Initial implementation audit (2026-12-05)

* Java main `TaskCancellation.java` blob `21772decc2d19b8da5478b9b1bc77852e4f5b583` uses a volatile cancellation poll and graph lock for authority changes; `TaskScope.java` blob `627e7e3203246511c2b0ae92fe1e4c9551e3fbaf` separately tracks physical scope quiescence. Audit volatile publication versus multi-node cancellation and callback lifetime; do not count this as full proof.
* LLVM main `TaskCancellation.hpp` blob `b0e3e51d081e7c476f8f62bc665ac342e60768aa` takes a graph mutex in `is_cancelled()`, and allocates cancellation batch storage before graph commit. Measure contention and cancellation allocation behavior; preserve transactional admission and all-before-commit allocation failure safety. Do not replace the authoritative poll with unsynchronized state.
* Related existing integration work: [Java scope barrier #1019](https://github.com/atto-lang/atto-source.java/pull/1019), [Java loan binding #1043](https://github.com/atto-lang/atto-source.java/pull/1043), [Java lexical capture #487](https://github.com/atto-lang/atto-source.java/pull/487), [Java effect successor #530](https://github.com/atto-lang/atto-source.java/pull/530), [LLVM polling #719](https://github.com/atto-lang/atto-source.llvm/pull/719), [LLVM capture ownership #728](https://github.com/atto-lang/atto-source.llvm/pull/728), [LLVM hook IDs #1615](https://github.com/atto-lang/atto-source.llvm/pull/1615), [LLVM inline task #72](https://github.com/atto-lang/atto-source.llvm/pull/72), [.NET inline task #30](https://github.com/atto-lang/atto-source.net/pull/30). These are candidates to reconcile, not independent merge or parity evidence.


### Candidate fast poll protocol: atomic graph visibility under SC (2026-12-05)

Do not substitute a bare per-task atomic boolean for the current LLVM graph-locked authoritative poll: a cancellation batch may publish several node bits before it has committed the entire ownership subtree. A speculative observation must not return a staged bit or authorize admission. One conservative candidate uses one serialized graph writer, a nonwrapping even/odd epoch, sequentially consistent atomic node flags and a permanent fast-path-disabled bit. No production ABI or memory-order weakening is admitted by this proposal.

* Prepare all fallible allocations before beginning the odd epoch. Under the existing authority lock publish an odd epoch, update the appropriate atomic flags, complete the authoritative cancellation batch, then publish the next even epoch. Do not hold an odd epoch across callbacks; never allow an exception to strand an open epoch. Initialize unpublished child flags before any reader can acquire their lifetime.
* Poll a pinned, exact-incarnation node: read disabled, epoch, flag, epoch, disabled (all SC); return the sampled flag only if both disabled reads are false and both epochs match and are even. Otherwise use the existing graph-locked authoritative query, without an unbounded retry loop. At epoch exhaustion, permanently disable the fast path under the lock before any subsequent writes; never wrap/reset while readers may exist.
* Conditional proof under SC: equal nonwrapping even epochs imply no writer interval crosses the epoch-read bracket; the sampled flag equals the committed flag at its read. A disabled transition during the bracket invalidates the result via the second disabled read. A locked fallback linearizes under the graph lock. This proves an abstract read property only, not lock freedom of target atomics, object lifetime, exact compiler lowering, resource bounds, reason access, or production weak-memory refinement. Reparent/admission/result commitment must still use the authoritative transaction, never this read alone.
* A future production implementation must establish exact object lifetime and generation fencing, SC ordering of all relevant atomics, exception safety of publication, scheduler checkpoint equivalence, and multiwriter serialization; test on x86-64 and ARM64. Do not infer that three or more SC reads outperform a mutex on every target: measure. If target atomics are not lock-free, choose the existing safe implementation or reject a strict profile.

The [two-child poll epoch checker](../formal/check-task-cancellation-poll-epoch-v1.mjs) explores one serialized writer, a poll spanning staging and commit, fixed child identities, and an intentionally tiny epoch limit with permanent locked fallback. It detects acceptance of an odd epoch, omitted validation, epoch wrap, and ignoring permanent disable. Unlike the previous lifecycle checker this targets partial batch publication, not cleanup or loan retirement. This is complementary to .NET #760 scope disposal, Rust #1445 receipt identity, and LLVM #1615 registration identity exhaustion. Java's current volatile poll and LLVM's mutex query require independent refinement/equivalence work before sharing this protocol. No compiler parity is asserted.

Initial follow-up parity scope: Java #487/#530 (capture/effect reconciliation), #1043 (exact loan lifetime); LLVM #719/#728 (cooperation/capture proofs), #72 (inline task), #1615 (registration IDs; main already has nonwrapping IDs and exhaustion test, compare full current semantics before disposition); .NET #30 (inline CIL), #760 (scope oracle); Rust/Wasm #438 (inline task cleanup), #245 (restricted captured task). Shared conformance #877 covers logical task budgets. Other backend targets (Forge, Cranelift, JS, Wasmtime, self-hosted Atto, realtime, HDL) require their own target-specific executed positives/negatives and placement/poll evidence; an unsupported target is not equivalent to a passing test. No private CI transfer is authorized by this spec.


### Narrower monotonic false-only polling candidate (2026-12-05 follow-up)

For the currently observed LLVM graph-locked cancellation semantics, the earlier epoch design is unnecessary if the runtime maintains a single monotonic false-to-true flag for each pinned task incarnation. Prefer the narrower candidate in [LLVM #1850](https://github.com/atto-lang/atto-source.llvm/pull/1850): a sequentially consistent atomic false read returns immediately; a true read takes the authoritative graph mutex and rechecks. A target without an always-lock-free atomic bool uses the old mutex path. No counter, epoch reuse or unbounded spin is needed.

Conditional argument: each cancellation batch publishes all affected flags under its graph lock before its commit/unlock. Each flag is initialized before its object is published and never reset or reused within that incarnation. A false load for an affected node must precede its true store in the SC order, hence precede that cancellation's commit; an unaffected false node is simply uncancelled. The true path waits for the writer's unlock, then reads committed state while holding the same lock. This preserves linearizable single-node observations, including poll-before-commit followed by poll-after-commit. It does not authorize admission, prove physical retirement, or make a compound snapshot of multiple nodes. All fallible batch preparation must precede flag publication; no callbacks under the graph lock, no stale pointer or stale-generation access.

[The two-poller reference model](../formal/check-task-monotonic-poll-v1.mjs) exhaustively explores 614 states and 1183 transitions with two fixed nodes and up to two invocations per poller, one atomic transaction and SC loads. Three mutants are detected: staged true return, commit before all affected flags, and reuse of cached false. This is bounded evidence, not a general C++ or Java memory-model refinement. The conditional argument covers arbitrary batch size under the stated assumptions; actual implementation and lifetime proof remain independent.

LLVM #1850 includes a standalone exact-blob helper/test compiled locally on x86-64 with GCC 14.2 and Clang 17 at O0/O2, both ASan/UBSan, and GCC TSan; each run exercised 1000 staged two-child transactions. The full runtime integration gate, ARM64, actual guest, real workload throughput and all other backend parity remain unverified. Java main's volatile false read is already inexpensive, but both true and cancellationReason reads can observe staged state and its existing batch loop performs potentially fallible allocation during publication. Do not claim equivalent graph-commit visibility or simply copy this optimization into Java until its reason API, publication failure paths and scheduler lock order are audited. The spec's earlier epoch candidate is retained as an alternative for a future need to fast-path true observations; it is not required by this narrower implementation.


### Java shared publication marker (2026-12-06)

[Java #3331](https://github.com/atto-lang/atto-source.java/pull/3331) implements a distinct refinement of the same committed-cancellation observation contract. Each live task holds one nullable volatile batch reference instead of a separate volatile boolean and reason. Each cancellation transaction allocates one batch with a final reason and volatile commit marker, discovers its affected subtree and collects revokers before staging, assigns the shared reference and completes ownership mutation under GRAPH_LOCK, then commits once. The batch does not retain the graph. A late child of a cancelled owner inherits the already-committed reference under the lock; an already-cancelled independent task retains its original batch.

The common running poll reads a null reference and returns false without taking a graph lock or allocating a new object. A non-null reference exposes its reason only after the shared volatile commit. Unlike the LLVM false-only optimization, true does not need a mutex in this Java candidate. The release/acquire synchronization on the same committed volatile field orders prior staged reference writes and authority updates before observations after that acquire; a subsequent fresh read of another affected slot must observe its publication. A reader that sampled null before commit may return false, linearized at that earlier read; no persistent cached false is allowed. This conditional JMM argument assumes correct initialization, one serialized writer transaction, fresh reads, immutable first reason and no abort after staging. The graph lock remains the admission, ownership and callback-registration authority; publication is not physical quiescence or a multi-call snapshot.

The [bounded shared batch model](../formal/check-task-shared-batch-publication-v1.mjs) explores two affected nodes, one independently cancelled node, one writer, and up to three sequential observations, with an abstract prepublication failure. It checks 228 reachable states / 556 transitions and detects five mutants (early commit, abort after staging, early callback, staged reason visibility, cached false). No theorem of arbitrary allocation failure, callback liveness, JVM implementation correctness, or scheduler refinement is claimed. Java still has potential allocation failures in dispatch admission and postcommit observer collection; these need a separate no-loss queue/retirement proof, fault injection and review. The model's abort case refers only to preparation, not recovery from arbitrary JVM fatal errors.

Exact local source evidence on OpenJDK 21.0.12.1 x86-64: Java #3331 head ee4690309645a925ec3eb7a3fc04a828294cf914, runtime blob a9c1bab8619cbabef066166cf7d7aad0b4de87a6, marker 29df8e7d6427c8eaf82a00d08a16f2faf934cbde, helper litmus 6e6d24038f1fec4453a4cda77ad5be6122b0d9e8, runtime litmus 342b3cbad70e40e6caec73a76bb8e44b0ef7c8ab. All four file hashes were verified locally. Both 1000-iteration publication and 300-by-64-child runtime litmus runs passed in normal and interpreter-only mode; the exact original Java runtime blob 21772decc2d19b8da5478b9b1bc77852e4f5b583 failed the same runtime litmus under -Xint while observing a child after parent cancellation. Existing ThreadDeath removal diagnostics were excluded from the otherwise strict javac lint gate. This is actual isolated host-runtime regression evidence, not whole-compiler/guest/Graal Native Image qualification. The full scheduler integration, native targets, benchmarks and other backends remain unverified.


### Prepared cancellation dispatch (2026-12-06 follow-up)

Java #3331 now additionally reserves the thread-confined FIFO node and initial thread-local queue storage before mutating the cancellation graph. On the normal committed path, submitting a prepared node is a pointer splice and draining uses pointer removal instead of growing an array-backed deque. Nested cancellation preserves FIFO and does not recurse into another drain. The first fatal host callback error is retained while admitted nested work drains. Discarded precommit preparation cannot execute its callback. Preparation and settlement must occur on the same thread, without intervening guest calls; graph mutation and publication remain under GRAPH_LOCK, and callbacks run only after releasing it.

The [prepared dispatch reference checker](../formal/check-task-prepared-dispatch-v1.mjs) explores a root and up to two nested actions on one thread. It explores 123 states and 158 transitions, including 22 failure/discard transitions and 28 terminal drain transitions. Four injected mutants are rejected: enqueue before commit, loss on postcommit admission failure, dropping queued work after a fatal callback, and replacing the first fatal error. This is bounded safety evidence, not fairness, arbitrary JVM fatal recovery, physical retirement, or a general no-allocation proof.

The standalone Java dispatch helper and litmus were compiled with OpenJDK 21 using strict lint excluding the pre-existing ThreadDeath removal category, then executed in normal and interpreter-only modes. Each exercised 300 FIFO/fatal recovery rounds, an 8000-action nested chain, discarded preparation, duplicate settlement rejection and thread isolation. The modified integrated TaskCancellation class and full guest scheduler require new exact-head testing. In particular, postcommit observer collection still allocates and callback code may allocate; no complete OOM or no-allocation guarantee is made.

Current-main parity audit: .NET `runtime/Ores.Net.Runtime/OresTaskScope.cs` blob `3703b519acfbd809ee9641b8210c1e872dc65d33` uses a bounded serialized Channel, scope CancellationTokenSource, separate result and retirement witnesses, and observer-forwarder drain; it is not a graph cancellation implementation. JS `src/task-future-host-v1.mjs` blob `eb96a8a1077ad734a50310c26eea28e7077cab59` is an experimental affine result/control host adapter delegating cancellation to a supplied callback, not source lowering. Rust `tests/task_future_control_failclosed.rs` blob `dc53450067f65ca82b828551d6fe2c6ad47e6e83` explicitly rejects unimplemented TaskFuture control forms; this is negative admission coverage, not runtime parity. Do not port Java's representation mechanically to these targets or claim guest support from host oracles.
