# Oreslang actor hot-reload — eight transitions × two actor kinds

**Scope clarification.** The historical JIT labels below refer only to optional optimization or instrumentation of an independently runnable AOT actor generation. JIT-only images are inadmissible. A dynamically linked dependency or a dynamic dispatch site never grants live upgrade rights. Ordinary bindings remain pinned.

**Status: draft release gate: sixteen SHARED/PRIVATE actor-kind × backend/mode cases. Real source-compiled slices have passed; complete AOT/JIT parity has NOT.**

For each of the eight backend/mode transitions below, require **both SHARED and PRIVATE** actor observations (16 independent records, schema v2). This matrix tests **guest code** transitions, not simply whether the Oreslang
compiler's own Java host was built as a Native Image:

- GraalVM: AOT -> AOT, AOT -> JIT, JIT -> AOT, JIT -> JIT
- LLVM: AOT -> AOT (PIC), AOT -> JIT (ORC), JIT -> AOT, JIT -> JIT

Each unsupported target mode must be recorded as unsupported and blocks
certification of the full eight-way matrix. Do not treat Graal Native Image
with an embedded interpreter as proof of guest native JIT. JVM/Truffle JIT,
native host AOT with guest interpretation, native host AOT with an optimizing
guest runtime, and LLVM ORC are different executable configurations.

## Normative scope gate — actor-only live replacement (2026-12-13)

The [language-owner amendment in atto-spec #744](https://github.com/atto-lang/atto-spec/pull/744) distinguishes static/dynamic package linking, actor image staging (hot loading), and same-incarnation generation publication (hot upgrade). Ordinary dynamic linkage does not confer authority to replace live code. Only actors are hot-load/upgrade targets; a supervisor qualifies only when implemented as an actor. Non-actor supervisors may orchestrate child upgrades, not replace themselves.

Apply the [actor-only linkage/upgrade qualification registry](../contracts/actor-only-hot-upgrade-linkage-v1.json) separately from the historical eight-way transition matrix. Test actual requested linkage, actor scope, generation-bound helpers, rejection of independent non-actor replacement, and unchanged live state/bindings after denial. A precompiled actor image can be hot-loaded without JIT; prelinked version activation proves neither dynamic linking nor runtime image loading. Startup library replacement and process restart do not establish same-incarnation upgrade. Existing supervisor/ETS observations in UHL-1 measure coordination or actor-owned state continuity, not independent replacement of the control plane or table implementation.

All new registry cases are NOT_EXECUTED; older actor evidence does not certify them. Unsupported profiles must reject explicitly and cannot be counted as positive upgrade support.

### Abstract admission and publication model

Run `node --test tests/actor-only-hot-upgrade-linkage-model.test.mjs` (source-free; no backend certification). The model enumerates 256 Boolean gate valuations (one admitted), eight independently omitted-gate counterexamples, and 16 malformed/missing-evidence cases. Its finite transition system explores 30 reachable states and 240 edges, including four publication edges. It abstracts one actor, up to two upgrades and two pins, one immutable shared binding, and atomic actions. The invariant follows by induction in this abstraction: link, pin/unpin, stage and abort preserve the active generation; only actor commit from a staged, drained state increments it. No modeled transition mutates shared bindings or actor identity. These are model results, not proofs of concurrent native implementation refinement, real authorization, state migration, mailbox settlement or physical pin discovery.

The complementary [ticket lifecycle model](../tests/actor-only-upgrade-ticket-lifecycle-model.test.mjs) separates staging from freezing and checks single-use transaction authority. The committed test blob `bb05480272010242675176717f93cb635bc58839` was reproduced locally with matching Git blob identity and passed `node --test` on Node 22.16.0 (host/source-free only). It explores 96 reachable states and 2,496 transitions with seven successful publication edges, 324 stale-ticket action checks, 21 exhausted-ticket stage checks, and three independently weakened guards detected. Bounds: one actor with a foreign actor identity as a negative control, at most three tickets, three generations, two active execution pins, no real scheduling/heap/FFI or persistence. This does not certify backend execution or unbounded refinement.

### Backend source inventory (2026-12-13; not executable evidence)

| Backend | Observed current-main source anchor | Next gate |
| --- | --- | --- |
| LLVM | [NativeActorHotUpgradeGate.hpp](https://github.com/atto-lang/atto-source.llvm/blob/main/src/main/cpp/oreslang/runtime/NativeActorHotUpgradeGate.hpp), blob `7383a51eda7db2e8869e8053379481f932906fd3` | Host actor identity and shape gate; prove compiler-inserted pins and exact actor-private closure, shared bindings unchanged. |
| Java | [HOTLOAD_OPERATION_SCOPE.md](https://github.com/atto-lang/atto-source.java/blob/main/docs/HOTLOAD_OPERATION_SCOPE.md), blob `7028ef525994531626f476bf515058f4f0546037` | Distinguish service/guest-root route replacement from same-incarnation actor upgrades; no state-schema or closed-world guest machine-code AOT claim. |
| Wasm | [hot-load-abi-v1.mjs](https://github.com/atto-lang/atto-runtime.wasm/blob/main/src/hot-load-abi-v1.mjs), blob `8829295131e0aca4403aff3b6444baa8886b6139` | Explicit unsupported broker; preserve denial until actor lifecycle is implemented. |
| .NET | [UniversalHotLoadV1.cs](https://github.com/atto-lang/atto-source.net/blob/main/runtime/Ores.Net.Runtime/UniversalHotLoadV1.cs), blob `1aa5d3a479eeadccc8067b1c7db8754cc240abdf` | Explicit unsupported native AOT operations; qualify an actor-image mechanism without managed JIT fallback. |
| Forge, Cranelift, Rust, JS | No matching hot-load/upgrade/generation-lease filenames in sampled main trees | Inspect actual implementation and open work; absence of a filename is not proof of absence of capability. |

All 24 guest qualification intents remain NOT_EXECUTED across every profile. This inventory is a source inspection, not a new backend result. Do not turn these observations into pass receipts.

## First release slice — source-generated SHARED and PRIVATE same-domain actors

Compile Oreslang Counter v1 and v2 with identical state schema, wire ABI,
capabilities and actor kind. v1 starts at count=1, accepts +41 and emits 42.
Freeze new ingress, stage v2, then pin an old in-flight turn to demonstrate
that code publication/retirement cannot overtake outstanding generation leases.
For both SHARED and PRIVATE code-only upgrades within the same trusted allocation
and execution domain, after the pin drains publish exactly once, preserving the
**same ActorRef, actor-owned heap/allocation domain, mailbox, and count**. Do not rerun v2 on_start. v2's handler
changes its behavior on negative increments: -1 emits 43 and -2 emits 45.

Also test: wrong schema/wire/capabilities/signatures rejected; stale/foreign
actor and epoch tickets rejected; candidate initialization failure leaves old
generation serving; stop/send/freeze races have no duplicate delivery; await,
external callback, timer and FFI pins block retirement; 100+ upgrades neither
leak images nor unmap executing code. Include untrusted-native sandbox checks
as a separate profile; no source-to-native JIT for untrusted guest code inside
the trusted supervisor process.

## Evidence and current boundaries

Use node bin/actor-hot-reload-matrix.mjs init /tmp/hot-reload.json to initialize
an all-blocked evidence report. Only actual backend source+binary test runners
may populate executed observations. Run node
bin/actor-hot-reload-matrix.mjs check /tmp/hot-reload.json to reject missing
transitions, zero-step CI jobs and violated actor invariants. It **always**
refuses to certify production hot reload, even for a synthetically all-pass
report: reported observations are not authenticated by a local parser. External
CI attestation must independently verify the exact source tree, runner job
steps, compiled guest image digest and execution logs.

The source-free node:test cases exercise evidence admission **only**. Actual independent private-runner guest evidence now exists for **narrow source-compiled slices**:

- [GraalVM/Truffle source guest run #39505474852](https://github.com/daedalus-fab/daedalus-e2e/actions/runs/39505474852): 4 JUnit tests, zero errors/failures/skips. Two independently owned SHARED/PRIVATE actors, 128 repeated code-generation swaps per kind. 90 exact Git-blob-matched source/compiler/test files from Java PR #1751 HEAD `49f6e4c40f64d1111acf7653250042b173849cc4`.
- [LLVM source AOT/PIC run #39503993056](https://github.com/daedalus-fab/daedalus-e2e/actions/runs/39503993056): actual `.ores` to LLVM IR and PIC, SHARED + PRIVATE native actor-heap fixtures, normal and ASan/UBSan PASS. 101 exact Git-blob-matched compiler/runtime/fixture files from native PR #774 HEAD `f93bffe673a0ba4f085bbc7df27a70a7c252d905`.

These private CI mirrors are **verified focused file closures, not byte-for-byte complete original repository trees**. They used local test-org checkout with no cross-org secret. Source-org Actions may still fail before any executed steps. Neither run authenticates all sixteen mode transitions; Graal guest AOT/Native Image, LLVM ORC JIT, full suspended-frame pinning, and physical process/sandbox assertions remain blocked. Do not insert synthetic "executed" rows on this basis.

PRIVATE trusted actors may perform **code-only** generation changes within their
existing authorized allocation domain without migrating their actor-owned heap.
Changing address space, runtime allocation domain or physical sandbox is a
**different transfer protocol**: keep the logical ActorRef stable, checkpoint
and restore into a newly authorized heap, prove containment, and audit in-flight
mail/await/FFI/IO resources. UNTRUSTED sandbox upgrades also require independent
containment evidence and are **never** admitted as one of these 16 trusted
code-only cases. The v2 matrix refuses changed allocation-domain identity.

Use cross-organization private CI mirroring only with explicit authorization,
restricted private destination and immutable source Git blob verification.
Never treat a GitHub workflow with zero actual executed steps as test evidence.
