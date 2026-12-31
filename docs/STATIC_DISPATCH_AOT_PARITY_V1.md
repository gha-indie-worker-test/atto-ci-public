# AttoLang dispatch parity: source corpus and evidence admission v1

**Status: SOURCE_CONTRACT_ONLY.** This corpus adds no independent compiled guest run, no Graal Native Image, no NativeAOT, no Wasm artifact, no Forge binary, and no benchmark claim.

## Existing work; do not duplicate
- Shared policy [oreslang-common-source #265](https://github.com/ores-truffle-oreslang/oreslang-common-source/pull/265) defines `DIRECT`, `STATIC_WITNESS`, `CLOSED_INDIRECT`, `ACTOR_MESSAGE` and the post-macro verification obligations.
- [LLVM #1663](https://github.com/ores-truffle-oreslang/oreslang-source.llvm/pull/1663) has direct-class candidate guest and native test harness. Its private exact-blob run is **not** an exact-root-tree source-org acceptance run, and the source runner's zero-step job is **NOT_EXECUTED**. Independent approval is missing.
- [Java #2814](https://github.com/ores-truffle-oreslang/oreslang-source.java/pull/2814) stages dispatch plan integration; [Java #2827](https://github.com/ores-truffle-oreslang/oreslang-source.java/pull/2827) pins override-safe JVM guest semantics. Neither proves Graal Native Image full AOT.
- [.NET #467](https://github.com/ores-truffle-oreslang/oreslang-source.net/pull/467) rejects forged CIL indirect opcodes for static helpers. Nominal method compilation is not yet implemented as full NativeAOT.

## Compiled test boundary
The first two fixtures copy the validated **source text** from LLVM #1663: concrete mutable receiver and overload both must return exit code 42 at **O0 and O2**, and their **exact direct-call callee identities** must appear in compiler-emitted IR/metadata. Four negative fixtures reject wrong arity, unknown target, duplicate slot even if unused, and private access **before emitting IR or artifacts**. Compiler-specific diagnostic text may differ; the adapter must map into the stable diagnostic class.

These common `.atto` fixtures are *candidate inputs*: only LLVM #1663 currently describes an executed implementation slice; the conformance repo is **not** claiming all five backends accept their syntax. Unsupported features must report `NOT_IMPLEMENTED` without guest execution or partial CIL/IR claims.

The other three categories remain **nonpromoted** pending compiler-aware positive and negative fixtures: generic trait witness and instantiation budget; closed virtual table/override fallback; actor message admission, generation fencing, and physical mailbox isolation.

## Receipt trust boundary
`node --test test/static-dispatch-aot-parity-v1.test.mjs` runs source/receipt-shape tests only. `node tools/verify-static-dispatch-aot-v1.mjs path/to/candidate.json` can only produce `CANDIDATE_FORMAT_VALID_REQUIRES_INDEPENDENT_ATTESTATION` and `verified=false`; JSON fields are **untrusted claims**. Do not turn its success into a CI/merge pass.

A trusted verifier must independently fetch the exact job attempt and **nonempty executed steps**, authenticate the source head and root tree, hash compiler binary and sealed `.atto` input blobs, inspect emitted direct targets, check emitted artifacts, and execute AOT guest binaries at both optimization levels with runtime JIT/compilation disabled. A source-org `steps=[]`, `runner_id=0`, missing check, or incomplete root provenance is **NOT_EXECUTED**, even if a private alternate-org subset succeeds. Private cross-org source copying additionally requires separate security authorization and an approved private destination; blob integrity is not approval.

## Promotion gate
Do not merge a backend dispatch PR until (1) independent approval, (2) all applicable branch checks with real steps, (3) exact target identity and closed-world override/ABI/borrow/effect evidence, (4) positive **compiled guest** and negative rejection receipts, (5) bounded specialization and full AOT artifact evidence for the claimed backend. Keep JIT profiling devirtualization separate from proven static uniqueness. Benchmarks must report cold/warm runtime, compilation time, artifact bytes and both direct/virtual controls on matched toolchains.

## Chapter 27 agreement

Run from the conformance root with an adjacent atto-spec checkout at
[a4902dfbfb372a92fafa4932155a25f3f8240514](https://github.com/atto-lang/atto-spec/commit/a4902dfbfb372a92fafa4932155a25f3f8240514)
or the proposed successor revision.

```sh
ATTO_DISPATCH_SPEC=../atto-spec/spec/27-aot-overloads-nested-and-binary-patterns.md node --test test/static-dispatch-aot-parity-v1.test.mjs
node formal/LexicalDispatchClosedSlotReference.mjs
```

Every run checks a snapshot of the merged agreement. Setting the environment
variable also compares the supplied chapter with that snapshot. The nominal reference
extends the arity model with two enum identities at fixed arity. Neither
model supplies guest evidence for any pending category.

## Dependency linkage and call dispatch

Full AOT determines **when code is compiled**. Linkage determines **how a dependency is bound**. Dispatch determines **how a call selects its implementation**. All four combinations are valid language targets when the deployment profile supports them.

| Guest package linkage | Static dispatch | Dynamic dispatch |
| --- | --- | --- |
| Static | One known function in a linked archive | A runtime receiver selects a prelinked interface implementation |
| Dynamic | A fixed imported function from a validated shared library | A receiver selects a method from a validated module's typed table |

Static dispatch fixes a logical target even if the loader relocates an address or uses an indirect import stub. Dynamic dispatch uses a runtime value such as a receiver, tag or typed function handle. A vtable lookup does not load a library. Inlining and devirtualization may change the machine instructions while preserving the source semantics. Hybrid linkage selects static or dynamic per dependency edge. It never denotes a hybrid execution engine.

### Admission and lifetime

- Dev and release may use either or mixed linkage on qualified targets. Prefer dynamic for faster incremental development where verified and static for release. Reject an unsupported explicit request without silently changing it. Sealed and hard real-time guest packages are static. Closed dynamic dispatch remains valid if the target can prove its bounds, including timing where required. HDL requires static elaboration.
- Compile every reachable implementation, thunk, generic instance, resume and destructor before use. Retain all possible dispatch targets through tree shaking. Sealed tables close at link time. Governed tables close for each admitted generation before execution. Reject missing, duplicate, incompatible or unauthorized entries. No arbitrary symbol lookup, runtime code synthesis or interpreter fallback.
- Verify the transitive dependency closure, ABI, ownership, effects, capabilities and memory profile before any initializer. A zero-GC claim covers the applicable dependency allocations and cleanup. An import must not introduce a hidden collector or compilation dependency.
- Pin ordinary dynamic bindings for their lifetime. A new process can pick a compatible replacement. Only actor implementations may be upgraded live under the separate generation protocol. Pin old code through suspended calls and cleanup. Reject stale callbacks. Dispatch is never permission to replace a dependency.
- Record requested and observed package linkage separately from host runtime linkage. Test a fixed target and two distinct runtime receivers against both packaging forms with JIT off. Compare application results, effects, cancellation and cleanup. Inspect module identities and retained targets, accounting for devirtualization. A passing model supplies no guest execution evidence.

The existing direct-call fixtures retain their direct-target requirements. The separate `checkBindingPlan` model in the same verifier exercises one dependency edge and call site at a time. Its 16 profile combinations are policy tests only. Test mixed packages edge by edge. A dynamic site can have a single target after specialization. For differential execution, also exercise two receiver types to rule out an implementation that always selects the first target.
