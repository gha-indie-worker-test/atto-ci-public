# std.async conformance target v1

Status: NOT_EXECUTED; test plan only. Depends on atto-lang/atto-spec#905 and #906. Use canonical syntax from accepted spec, not invented examples.

| ID | Scenario | Oracle |
|---|---|---|
| A01 | Task and actor futures joined | correct ordered results |
| A02 | all_settled with failure | all outcomes retained |
| A03 | parallel_limit deferred jobs | peak active <= limit |
| A04 | map_limit ordered output | input order preserved |
| A05 | invalid limit | typed rejection |
| A06 | callback before/after completion | one delivery per registration |
| A07 | foreign duplicate completion | one terminal state |
| A08 | cancellation versus completion | one terminal state and cleanup |
| A09 | linear result callback plus await | reject duplication |
| A10 | cross-actor borrowed capture | reject |
| A11 | queue saturation | pending and active bounds |
| A12 | drain while active | not complete prematurely |
| A13 | close and submit | reject new work |
| A14 | channel to stream to Rx to actor | correct values and ownership |
| A15 | slow subscriber | bounded explicit overflow |
| A16 | switch_map cancellation | no stale delivery after defined boundary |
| A17 | deadline inheritance | no child deadline extension |
| A18 | scoped cancellation | no retained timers/subscriptions/locks |
| A19 | fused versus unfused pipeline | equivalent permitted observations |
| A20 | callback reentrancy | no internal-lock deadlock |

Run on java, rs, llvm, net, cranelift, wasm, js, forge, wasmtime in supported single/multi-thread profiles. Record exact head, guest command, actual steps, exit code and allocation evidence. Unsupported profiles must be explicit; no host-only or zero-step evidence promoted to VERIFIED. Related #2327.

## Callable effect color cases

| ID | Scenario | Oracle |
|---|---|---|
| A21 | ordinary map with non-suspending callback | accept |
| A22 | ordinary map with suspends callback | reject expected/actual color mismatch |
| A23 | declared suspends callback without await | reject |
| A24 | hidden transitive suspension in ordinary callable | reject |
| A25 | generic or alias erases suspension color | reject |
| A26 | interface override introduces suspension | reject |
| A27 | map_limit with suspends callback | accept |
| A28 | explicit non-suspending adapter to suspends slot | accept subject to spec |
| A29 | overload inference silently lifts suspends callback | reject |
| A30 | ordinary callable returns Future without suspending | preserve distinct return/effect contract; collection policy separately specified |

Exercise `suspends` and its equivalent spellings `susp`, `⧖` and `∂`. Include function/method references, lambdas, generic inference and indirect dispatch. NOT_EXECUTED.

## Typed local control for A23

[Five executable inputs](../fixtures/callable-suspension-v1/manifest.json) isolate the initializer effect. Compile each file separately in a clean output directory. Execute the positive module and inspect its integer return value. Require a typed mismatch at the marker and no emitted module for each negative. A backend that rejects every marked lambda as unsupported has yet to demonstrate the mismatch.

Local Node 24.24.0 check of [JS scalar compiler 4caf972](https://github.com/atto-lang/atto-source.js/commit/4caf972bc14408e8b3c0d366c1e897e7de980363) against fixture revision `9916c606e46fd76d552f607252bf8831a31bb4e9` used the in-memory `compile` entry point. The ordinary emitted ESM returned 42. All four marked inputs threw `E_CALLBACK_EFFECT` at 3:5 before returning a module. The manifest tracks outstanding portable qualification. A22 still requires actual collection dispatch. See [the JS tests](https://github.com/atto-lang/atto-source.js/pull/1347) and [the language contract](https://github.com/atto-lang/atto-spec/pull/907).

## Executable fixtures v1

[`fixtures/std-async-composition-v1`](../fixtures/std-async-composition-v1/manifest.json) turns A02, A03, A04, A05, A08 and A18 into runnable guest programs. It also adds cases for `any` and `parallel_limit`. The fixtures follow the normative [std.async composition contract](https://github.com/atto-lang/atto-spec/blob/main/language/std-async-composition-v1.md).

Run them against any backend that can execute a `.atto` file:

```bash
node bin/std-async-composition-v1.mjs --backend <name> -- <command that runs one .atto file>
```

Status, all 14 cases (fixtures use canonical `susp fnc`; Futures come from `task { }`):

- Java: EXECUTED_LOCAL, 14/14, at atto-lang/atto-source.java#3912 head `0410d5bc37` ([evidence](../evidence/std-async-composition-v1-java-20261219.json)).
- rs: REJECTS_UNSUPPORTED, every case rejected with no artifact ([evidence](../evidence/std-async-composition-v1-rs-20261219.json), atto-lang/atto-source.rs#2296).
- llvm: REJECTS_UNSUPPORTED, every case rejected with no artifact ([evidence](../evidence/std-async-composition-v1-llvm-20261219.json), prerequisites in atto-lang/atto-source.llvm#2473).
- Every other backend: NOT_EXECUTED.

REJECTS_UNSUPPORTED is conformant fail-closed behaviour, not a pass. A06, A07, A09–A13, A16 and A17 still need fixtures, as do the actor parts of A01 and A14, and A19–A30 are unchanged.

### Expanded qualification matrix

The runner now covers 156 cases. Nine cover the channel stage
`Future.map_limit(input, limit, worker, output)` (A14, A15) twelve cover
`Stream.from_ch`, thirty-one cover Stream operators, and twenty-six cover
`Stream.merge` and `Stream.zip` (A14, A18). A01-TASK covers ordered task inputs only.
Actor replies still require a separate guest. The first 14 cases retain
their historical local receipts. Unsupported rejection may happen before
resolution of Future members and cannot demonstrate operation coverage.

| Backend | Historical 14 | 156 single | 156 multi |
| --- | --- | --- | --- |
| Java | local 14/14 | local 156/156, awaiting review ([receipt](../evidence/std-async-composition-v1-java-single-20261231.json)) | NOT_EXECUTED |
| rs (browser) | rejected | NOT_EXECUTED | NOT_EXECUTED |
| LLVM | rejected | NOT_EXECUTED | NOT_EXECUTED |
| Rust native, .NET, Cranelift, Forge, JS, Wasmtime, Wasm, realtime | NOT_EXECUTED | NOT_EXECUTED | NOT_EXECUTED |

Run the backend command twice with the applicable guest scheduler settings.
Record observed mode and exact compiler revision separately. Preserve full
diagnostics for failures. Promote only after independent evidence review.
Use a separate lifecycle lane for same-task TaskId, bounded waiters, cleanup,
retained bytes and no-collection checks. These stdout cases cannot prove them.

### Composition without virtual function members (C01-C04)

Eighteen cases check that ordinary callables are enough. None of them uses
`::partial`, `::curry` or `::ref`.

| ID | Requirement |
| --- | --- |
| C01 | Functions, module functions, capturing lambdas and method lambdas fill worker slots, and Future, Channel and Stream operators chain |
| C02 | Worker input, worker result, list result and channel element types are checked before guest code runs |
| C03 | A suspending lambda is rejected with `E_EFFECT` in a slot that excludes suspension |
| C04 | Concurrent workers cannot share a mutable local |

On 2026-12-31 the other compilers were run on all 156 sources, each mode with a
passing control program. Every source was rejected with no artifact. That is
fail-closed behaviour, not a pass, and no receipt is filed for it.

| Compiler | Commit | Modes |
| --- | --- | --- |
| rs | 3eebd737e | wasm output |
| LLVM | 26115c55c | `--emit-llvm` |
| Cranelift | 64d6f4ccc | `check`, `run`, `emit-object`, `emit-hosted-nominal-object-v1` |
| .NET | 09ff4d374 | default, `--typed-scalar-v1` |
