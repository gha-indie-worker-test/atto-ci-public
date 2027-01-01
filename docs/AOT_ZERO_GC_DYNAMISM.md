# NET — controlled dynamism for AOT and zero guest-GC

Every supported Atto deployment requires **full guest AOT**, including development, tests and debugging. OresVM hosts compiled code and owns scheduling, isolation and lifecycle. It must never interpret Atto source, AST, IR or bytecode. Every reachable path must work with JIT disabled. Reject unsupported programs before executable output.

Only optional optimization of existing AOT code and authorized instrumentation of side effects (such as logging and tracing) may use JIT. Never use it for initial compilation, missing targets or recovery. Sealed builds disable JIT entirely. Preserve application effects and cleanup when probes are disabled, refused or removed. Qualify zero guest tracing GC and process zero GC independently.


**Design directive / TARGET; not a passing backend receipt.** Companion to [organization policy PR #38](https://github.com/ores-truffle-oreslang/.github/pull/38) and [canonical language-spec PR #18](https://github.com/ores-truffle-oreslang/attolang-language-spec.md/pull/18). Also follow [AGENTS.md](../AGENTS.md).

## Required design constraints

- Require a full guest AOT baseline. Select sealed execution or governed loading of precompiled modules with versioned ABI, authenticated manifest, capability checks and generation fences. Host-only AOT cannot qualify. Reject runtime source compilation, eval, unknown proxy targets, unbounded reflection and class injection before executable IR.
- **Compile-time mechanisms:** retain inheritance, virtual dispatch, generic/typeclass specialization, hygienic macros and statically compiled closures, async frames and actors through a finite closed-world reachability registry. Proxies are typed build-time forwarders/interceptors for known classes or finite interfaces; do not expose private members or misclassify static methods as instance methods.
- **Memory safety:** every allocation and closure/frame/actor state has checked `rt take`/`rt copy`/`rt borrow`/`rt share` ownership, explicit drop and bounded quota/OOM. Strong cycles require safe weak/region strategies; long-lived actors need reclamation *before* termination. No borrowed references, raw pointers, hidden host capabilities or function/closure objects through channels/pub-sub. Cleanup and revocation across `await`, cancellation, restart and I/O must be generation-fenced and exactly once.
- **Language rules unchanged:** no implicit conversions, no operator overloading, no `%`/`^`/`^^` operator reintroduction, no automatic nested `Future`/`Option` flattening, no guest-to-host logic relocation just to pass source tests. Keep canonical `.atto`; legacy `.ores` is migration-only.
- **Claims:** distinguish host AOT from full guest AOT and guest zero tracing-GC from process zero-GC. Do not infer hard real-time guarantees merely from arena allocation or non-GC drop.

## Backend boundary

NativeAOT precompiles the .NET host but retains managed GC; require proof that guest AttoLang functions execute as AOT-lowered code, not host interpretation. Do not use Reflection.Emit, open-ended reflection, dynamic binding or missing NativeAOT/trimming descriptors in strict mode. Guest arenas and process GC must be reported separately.

## PR / conformance test gate

| Compile/execute positive `.atto` | Reject or stress |
| --- | --- |
| Known-class proxy forwarding, static facade, virtual method reachable in linked artifact | runtime eval/class injection, unknown proxy, private method escalation, open-world reflection, missing tree-shake edge |
| Owned closure capture, bounded task frame across suspension, actor message move/copy | escaping borrow, strong cycle, closure sent via channel, use-after-move/double drop |
| Long-lived actor churn, shutdown/restart/cancellation during I/O | quota exhaustion, stale actor generation, teardown race, invalid pointer/handle |
| Real emitted AOT guest artifact + native/Wasm guest execution | source-only fixture, parser-only check, host mock, interpreter fallback, empty job steps |

Report exact main/PR head and tree SHA, canonical fixture blob, compiler executable hash, target artifact digest, runner and nonzero executed steps, and allocator/GC instrumentation. `steps=[]` or `steps=null` means runner-admission failure / **NOT_EXECUTED**. Unimplemented strict-profile constructs must fail closed; no JIT workaround. No claimed five-backend parity until independently verified.
