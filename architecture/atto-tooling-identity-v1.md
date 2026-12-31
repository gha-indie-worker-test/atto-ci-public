# Shared Atto tooling identity and instrumentation contract v1

Status: proposed, owner-directed architecture work; implementation and guest qualification NOT_EXECUTED. This is an additive interoperability contract, not a replacement for atto-index-facts-v1, existing coverage map formats, profiler ABI, or debugger event schemas. The existing mandatory AttoIndex release contract (atto-index-release-v1.md), coverage G8 obligations and organization sealed-AOT/zero-GC rules remain in force.

## Responsibilities and profiles

Every source compiler owns checked semantic facts, source provenance, logical site inventory, and target-specific lowering maps. Execution hosts own actual lifecycle/scheduler/allocator events and transport; they must consume the producer's identity rather than regenerate it. In particular atto-source.rs produces Wasm and atto-runtime.wasm / atto-source.wasmtime consume compatible artifacts. Each independently implemented source compiler and each distinct execution profile is separately qualified. Java JVM and Native Image, .NET managed and NativeAOT, and Rust native/Wasm must not be conflated. Forge is qualified per actual target. Tool consumers remain Rust-first.

| Mode | Producer responsibility |
|---|---|
| index | Checked static facts, no guest instrumentation or required guest dependency |
| coverage | Pre-optimization semantic obligations, independently derived retained-site map, bounded counters |
| profile | Sampling symbolization and/or opt-in typed timing, allocation and actor events |
| debug | Native debug location maps and optional precompiled semantic diagnostic points |
| off | No optional probe execution, counters, recording buffers, initialization or runtime linkage attributable to these disabled modes |

Modes may compose; index-only must not change guest behavior or require SQLite/MCP in guest. Enabled-but-inactive overhead is a separate measured claim from compile-time disabled. Unsupported combinations must fail explicitly. Existing CLI flags remain authoritative until an adapter is verified; no new syntax or flag availability claimed.

## Identities and joining

Semantic identity identifies a checked declaration, value, control-flow edge, obligation, or other site in a versioned logical namespace. It is not a source line, runtime address, dense counter ordinal, actor instance or mutable display name. Include entity kind, package/module identity, checked declaration and disambiguating structural provenance; record macro expansion and generic instantiation lineage where applicable. Do not silently conflate shadowing, overloads, cloned/inlined sites, distinct instantiations or generated sites. Preserve logical source identity across target lowering; do not promise arbitrary edit stability. Any stable-ID algorithm and normalization version must be recorded. Until a canonical producer algorithm is ratified, use explicit independently verified mappings to existing IDs rather than inventing new IDs or claiming cross-backend equality.

Each publication binds its schema version, producer/compiler revision and executable digest, canonical source/configuration digest, target/profile, artifact digest, checked static manifest digest and, where required, independently derived lowering map digest. Hashes are typed algorithm-qualified digests of precisely documented bytes. Separate reproducible build identity from runtime boot/instance identity. A digest is an integrity identifier, not authentication; manifests and receipts require trusted provenance. Unknown versions, incomplete identities, duplicate or ambiguous mappings, incompatible scope, unverified provenance and mismatched digests fail closed. Consumers must not guess by line, function name or PC. Cross-build comparisons are explicit correspondence operations, never direct joins.

Coverage counters use existing coverage ordinals with the exact map identity; count saturation/overflow is explicit and cannot be interpreted as an exact total. Profiler and debugger events carry a stream/boot identity, actor incarnation where applicable, per-stream sequence and explicit loss/gap indicators. A process-local actor ID alone is insufficient. Counters are not ordered histories; observed events are not compiler facts or proofs. Static-only facts remain usable without a runtime artifact; runtime-to-static joins need verified exact compatible artifact and map provenance.

## Instrumentation lowering

Inventory comes from checked IR before target optimization. Actual retained-site mapping comes from emitted artifacts or an independently checked post-lowering representation. Optimizer cloning, inlining, folding and unreachable elimination require explicit mapping/disposition; missing evidence is unknown, not a proof of unreachability. Coverage obligations are not reduced silently. Preserve source-level debug ranges, inline frames, variable validity and optimized-out state; do not fabricate values. Sampling addresses resolve against exact build/module load ranges, not a different build. Profiling distinguishes actor CPU time, wall time, queue delay and sampling estimates; do not attribute a carrier's entire time to an actor.

Hooks are typed, bounded, nonthrowing, nonsuspending, allocation-free on the admitted hot path, with no per-event I/O or unbounded waiting. Atomic or single-owner buffering must be qualified for the target. On exhaustion telemetry reports loss or saturation without blocking application CONTROL or violating application cleanup. A collector may allocate on the host outside the guest hot path. Runtime enable masks select only previously compiled sites; sealed guest AOT does not acquire guest JIT, arbitrary patching, remote evaluation or arbitrary state inspection. Diagnostic controls must be explicitly authorized and scoped; production debugging is read-only by default. Never include raw payloads, addresses or secrets in portable event streams by default.

## Conformance and evidence

For each compiler/host profile and mode: demonstrate real guest output and relevant errors with and without the mode; inspect disabled binaries for absence of optional linkage/storage; test known branches and negative obligations, exact-map mismatch rejection, cloned and eliminated sites, shadowed values, counter saturation, stream loss, actor incarnation reuse, single-threaded and concurrent ownership/accounting where supported. Prove or model bounded recorder invariants and identity admission with explicit assumptions. Compare actual compiler-native common facts on byte-identical inputs, not target names or hand-authored fixtures. For concurrent code qualify admissible traces under the specified scheduling policy, not identical wall-clock timings. Breakpoint pauses and sampling perturbation are explicit exceptions to timing transparency, not permission to alter guest semantics.

Evidence states: PASSED, FAILED, UNSUPPORTED, NOT_EXECUTED, separately per capability and profile. Record exact compiler/head/tree, fixture bytes, executable and manifest digests, toolchain, run/job and actual step results. Reference model, schema checks, source inspection and host unit tests never certify guest instrumentation. Zero-step/no-runner CI is NOT_EXECUTED. Full guest AOT and process zero-GC require independent evidence. Do not weaken the existing release gates.

## Integration order

1. Reconcile existing index/coverage IDs and map adapters (Rust #892/#897, Java #2139, coverage #36).
2. Reconcile retained native probe maps (LLVM #1196) and native profiling qualification (#1235), Rust #932 and JS #425. Review existing common-source tracing proposal #121 and legacy tracing/manifest work before adding runtime ABI changes.
3. Publish a shared identity/receipt adapter and independent negative tests; retain existing tool wire formats until migration is explicitly versioned.
4. Qualify Java and LLVM plus shared Rust/Wasm producer, then distinct Wasm/Wasmtime hosts, .NET, Cranelift, JavaScript, Forge and additional source compilers including atto-source.rust. Do not duplicate source-compiler functionality in execution-only hosts.
5. Integrate consumer-side correlation in atto-index.rs, atto-coverage.rs, atto-profiler.rs, and atto-debugger.rs. Keep the release matrix fail-closed.
