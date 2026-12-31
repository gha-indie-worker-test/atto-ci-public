# Typed AI inference conformance — draft / NOT_EXECUTED

Depends on atto-spec typed AI inference and shared library proposals. These are scenario descriptions, not executable fixtures. Use deterministic fake providers and canonical syntax only after approval.

| ID | Positive control | Negative / fault |
|---|---|---|
| AI01 | Valid record decodes | Missing required field rejected |
| AI02 | Explicit bounded repair recorded | Fabricated field rejected |
| AI03 | Valid predicate evidence | Implicit prediction-to-verified conversion rejected |
| AI04 | Complete stream commits | Partial value passed as complete rejected |
| AI05 | Bounded queue drains | Slow consumer cannot cause unbounded growth |
| AI06 | Authorized tool runs | Forged capability denied |
| AI07 | Valid typed tool arguments | Invalid arguments never execute |
| AI08 | Retry within budget | Deadline exhaustion stops retry |
| AI09 | Cancel releases resources | Late completion cannot resurrect request |
| AI10 | Replay reproduces decoded value | Replay cannot repeat committed tool effect |
| AI11 | Actor-owned result transfers legally | Borrowed actor memory cannot escape |
| AI12 | Finite AOT schema | Runtime code generation rejected in sealed profile |
| AI13 | Redacted trace | Secret interpolation/trace leak rejected |
| AI14 | Bounded parser accepts input | Deep nesting, duplicate fields and overflow rejected |
| AI15 | Explicit provider capability | Unsupported guarantee fails closed |

Run on every currently declared applicable compiler profile, in single and multi-thread modes; reconcile profile inventory with canonical matrix rather than resurrecting retired backends. Record exact source blob, compiler head/tree, toolchain, actual job steps, guest artifact, outcome and allocation/GC evidence where claimed. A host oracle is not guest execution. All scenarios and profiles remain NOT_EXECUTED. No live provider credentials needed for deterministic fixtures; statistical model quality is a separate evaluation.

## V2 expanded scenario targets (AI16–AI60)

| ID | Positive | Negative |
|---|---|---|
| AI16 | valid closed scalar record | duplicate key rejected |
| AI17 | i64 minimum | below i64 minimum |
| AI18 | i64 maximum | above i64 maximum |
| AI19 | escaped surrogate pair | unpaired surrogate |
| AI20 | valid UTF-8 | invalid UTF-8 |
| AI21 | true bool | quoted bool |
| AI22 | string | numeric coercion denied |
| AI23 | valid EOF | trailing garbage |
| AI24 | required fields | missing field |
| AI25 | known field | unexpected field |
| AI26 | static schema | runtime reflection rejected |
| AI27 | canonical field ID | duplicate schema ID |
| AI28 | stable schema digest | wrong schema version |
| AI29 | valid slot | unbound slot |
| AI30 | escaped input | secret slot denied |
| AI31 | local provider | remote without grant |
| AI32 | authorized destination | wrong destination |
| AI33 | provider supported feature | unsupported feature |
| AI34 | transient retry | non-transient parse failure |
| AI35 | remaining parent credit | retry budget exhausted |
| AI36 | deadline remaining | deadline reset denied |
| AI37 | stream chunk within byte cap | byte overflow |
| AI38 | queue credit available | slow consumer full |
| AI39 | split valid stream | incomplete final stream |
| AI40 | attempt revision monotone | late old attempt |
| AI41 | strict complete | trailing comma strict |
| AI42 | explicit trailing comma repair | fabricated missing value |
| AI43 | validated predicate | predicate false |
| AI44 | matching evidence | evidence value swap |
| AI45 | independent verification | model asserts verified |
| AI46 | trusted proof checker | fabricated certificate |
| AI47 | authorized tool | revoked grant |
| AI48 | correct tool schema | wrong schema token |
| AI49 | receipt replay | conflicting receipt key |
| AI50 | in-flight tool | duplicate before commit |
| AI51 | cancel pending byte receive | late completion |
| AI52 | cancel consumer callback | retained continuation |
| AI53 | normal ownership transfer | borrow escape |
| AI54 | single guest carrier | foreign heap access |
| AI55 | multi-thread scheduling | double commit |
| AI56 | bounded device lease | KV budget overrun |
| AI57 | checkpoint safe metadata | live grant serialization |
| AI58 | migration fenced epoch | old epoch resumes |
| AI59 | redacted trace | protected secret trace |
| AI60 | offline recorded response | external effect replay |

All 60 rows remain guest NOT_EXECUTED until exact backend evidence. The JS host suite provides partial reference checks and one real compiled scalar guest consuming decoded data; it does not implement AI guest syntax or certify these 60 paired scenarios. Run applicable positive and semantic negative fixtures on Java, Rust (.rs), LLVM, Cranelift, .NET, JS, Forge and Wasmtime. Verify target inventory and distinguish unsupported from unexecuted. Both scheduler profiles require independent receipts. Hardware/specialized targets must record explicit unsupported scope.

## Rust host oracle runner

`tools/typed-ai-conformance` is a zero-dependency Rust crate that
validates `contracts/typed-ai-inference-v2.json` (60 scenarios,
16 profiles, all `NOT_EXECUTED`) and executes the host-decidable
subset against a reference oracle mirroring the Forge decoder and
the shared schema IR: strict/recovering decoding, schema digest and
version rules, request lifecycle (epoch, deadline, byte credit,
cancellation), and predicate assurance. The schema digest golden
vector `d5bca124da619f88` (age/name/active, version 1) is pinned in
its tests. Scenarios needing a guest, provider, tool grant, device
or trace are reported `NOT_EXECUTED` with a reason — never passed.
Current result: 33 executed, 27 not executed, 0 failed. This is a
host oracle, not guest execution; the contract's `guest_status`
values stay `NOT_EXECUTED` until backend evidence exists.

Run it with:

```sh
cargo test --manifest-path tools/typed-ai-conformance/Cargo.toml
cargo run --manifest-path tools/typed-ai-conformance/Cargo.toml -- \
  --contract contracts/typed-ai-inference-v2.json
```

