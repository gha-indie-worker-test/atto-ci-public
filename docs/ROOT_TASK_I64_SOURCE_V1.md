# Closed root Task<int> / Future<int> source slice

Experimental opt-in profile, stacked on #186. Full interop issue #183 and the
62 shared vectors remain pending. This profile does not enable general Task,
Observable or actor syntax in the shipping scalar/structured compiler.

Accepted shape:

```oreslang
pub fnc main(): int {
    const Future<int> f = Future.from_task(task { return 6 * 7; });
    return await f;
}
```

`let` also binds the single view. Payload is signed i64, copyable by construction.
The producer uses checked, capture-free scalar addition, subtraction and multiplication (4096 verified
operations maximum). Strings, other generics, captures, borrows, loops, nested
await, and actor operations fail admission. The scheduled form below admits
explicit cooperation and one retained scalar.

`oresnet check-task-i64` validates the closed program and existing verified SSA.
`oresnet compile-task-i64 ... --out OresGenerated.dll` emits the producer as
`RunTaskI64Producer() -> i64`, with checked CIL arithmetic. The dedicated static
NativeAOT host supplies the root Task-start / Future-projection / await / join
entry shim. It statically calls the compiled method through a delegate. This is
source-connected compiled execution, not source interpretation, runtime codegen
or arbitrary async-method lowering. Ordinary `check/compile` stays fail-closed.

Runtime nominal Owner and Future capabilities are distinct. The owner alone may
cancel before claim and owns a separate body-retirement receipt. The source root
creates one observer and awaits once; the observer contains no owner capability.
Observer cancellation detaches its registration and cannot cancel the producer.
The root joins the actual producer's body-return receipt even on failure.
Faulted cancellation-named exceptions remain failed; only preclaim owner
cancellation creates authentic cancellation. The closed guest body can currently
fail only through checked arithmetic, not throw/raise/panic syntax.

One shared pump drains a fixed-capacity 64-entry root queue, handing its carrier
back to the pool after at most eight producer turns when more work remains. Capacity
includes executing producers; no executor or OS thread is created per Task.
No actor authority flows into its callback. Each admitted producer is finite.
A cooperating step returns before the pump puts its owner at the tail of that
same queue. The active slot remains charged until the final step returns or
fails. PhysicalDone certifies that the producer returned and the runtime
released its closure and scalar frame.

Verification script: `verification/assert-task-i64-source.ps1` links and runs
source result 42 and checked overflow through a real NativeAOT compiler and
dedicated NativeAOT executable, plus eight profile-specific rejection cases.
Receipts bind source bytes, producer CIL, native binaries, output and failure.
Runtime tests separately exercise preclaim owner cancellation, observer-only
cancellation while a producer is live, and cancellation-named fault identity.
Execution evidence is recorded in the PR; no native pass is inferred from this
document or an old #186 receipt. Keep draft until exact-head execution.

## Current-main canonical syntax forward-port

The explicit root profile additionally accepts `pub susp fnc main(): int` (or `suspends`), a runtime `val` or `let Future<int>`, and `task<int> { return ...; }` (also `^`). The canonical form requires suspension permission; `async` is not a compatibility alias. Preserve the legacy Future.from_task path for existing guests. The ordinary compiler remains closed to this scheduled profile. The dedicated dual-lane workflow verifies canonical and long-marker forms, legacy compatibility, checked overflow, exact producer retirement, and no-artifact denials. This is not a general TaskFuture or actor scheduler implementation.


## Scheduled producer with `rt cooperate`

Within the canonical `task<int>` form, the compiler admits up to 16 explicit
handoffs. One immutable integer local may live across a handoff and supply
the returned value. The compiled method evaluates checked arithmetic at its
source position and writes the scalar to a runtime-owned slot. Its slot
address exists only for the current native call.

```atto
pub suspends fnc main(): int {
  val TaskFuture<int> answer = task<int> {
    rt cooperate;
    val int result = 6 * 7;
    rt cooperate;
    return result;
  };
  return await answer;
}
```

`compile-task-i64` emits `RunTaskI64Step(int pc, ref long slot) -> int` for
this form. Publish `Ores.Net.TaskI64NativeHost.csproj` with
`-p:ScheduledTaskI64=true` and the generated assembly path. The scheduled
host reports the observed handoff count alongside the existing result and
retirement receipt. The Linux closed-root gate builds both ABI variants and
checks their distinct receipts. The ordinary scalar compiler still rejects
scheduled task source.
