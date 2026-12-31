# AttoLang full-AOT executable feature gate v1

Every supported Atto deployment requires **full guest AOT**, including development, tests and debugging. OresVM hosts compiled code and owns scheduling, isolation and lifecycle. It must never interpret Atto source, AST, IR or bytecode. Every reachable path must work with JIT disabled. Reject unsupported programs before executable output.

Only optional optimization of existing AOT code and authorized instrumentation of side effects (such as logging and tracing) may use JIT. Never use it for initial compilation, missing targets or recovery. Sealed builds disable JIT entirely. Preserve application effects and cleanup when probes are disabled, refused or removed. Qualify zero guest tracing GC and process zero GC independently.

The v1 runner emits smoke evidence only. Engine-dependent Wasm execution and unverified native JIT policy cannot establish JIT-free execution. See [the baseline and optional-tier checks](AOT_EXECUTION_EVIDENCE_V2.md).


**Status: draft, not executed for any backend.** This source-only registry is a sibling of \`atto-spec\` PR #56 and \`atto-source.rs\` PR #242. It does not change the language, compiler, or runtime by itself.

## Purpose

Nine portable \`.atto\` sources cover:
- Four successful source-to-Wasm compiler and actual guest executions: scalar 42, recursive 55, canonical \`|n| : int ->\` closure 42, and tagged \`Option<int>\` matching 55.
- Five mandatory fail-closed rejections: arbitrary \`eval\`, runtime source compiler, arbitrary reflective dispatch, runtime native-symbol loading, and runtime type creation.

Every fixture has an exact Git blob SHA stored in \`contracts/full-aot-executable-gates-v1.json\`. The shared registry enumerates eight target profiles, **all initially \`not_executed\`**. A contract-test pass must never promote any feature or backend to executable parity.

## Real executable runner (Rust -> Wasm and Linux x64 LLVM adapters)

First, independently build the native \`attoc\` compiler from an exact source checkout of \`atto-lang/atto-source.rs\`. Then run:

\`\`\`bash
node bin/run-full-aot-executable-gates.mjs \
  --profile rust-source-wasm \
  --attoc /path/to/source-checkout/target/release/attoc \
  --source-repo /path/to/source-checkout \
  --checkout-head <actual-local-checkout-SHA> \
  --source-head <original-source-PR-SHA> \
  --source-tree <source-tree-SHA> \
  --receipt /tmp/atto-full-aot-execution.json
\`\`\`

A cross-organization exact Git-tree mirror has a **different commit SHA** but must have **identical tree SHA** to the original. The flags deliberately record those identities separately. Each fixture is SHA-verified before compiling.

The runner calls the real native \`attoc\` twice per fixture and requires identical emitted Wasm. It executes a real Wasm guest, checks the public \`main\` result, forbids pure-profile host imports and unexpected language panics, and rejects all five unsupported dynamic operations twice with stable \`E_*\` diagnostics and **no output artifact**. A failure writes no pass receipt.

**Native-AOT caveat:** This proves source-to-Wasm AOT emission and real guest execution, but Node's WebAssembly engine may internally JIT. Its receipt explicitly states \`native_aot_proven: false\`, \`runtime_engine_jit_policy: engine-dependent\`, and \`independent_provenance_check_required: true\`. It must not be used to certify LLVM/GraalVM/.NET/Forge or precompiled native Wasm targets.

## Host-only contract checks

\`\`\`bash
node --test tests/full_aot_executable_gates.test.mjs
\`\`\`

These tests verify the nine real Git object hashes and reject forged pass statuses, duplicate or unsafe paths, missing evidence fields, contradictory native-JIT profiles, or a native backend adapter pretending to work. The workflow \`.github/workflows/full-aot-executable-gates.yml\` intentionally runs **only** these host tests.

## Next adapters and promotion

For each other backend, add an independently implemented compiler adapter that yields:
1. A statically compiled executable or precompiled native module with verified compiler/source SHA and artifact hash.
2. Correct observed output/exit, deterministic negative compilation diagnostics, and proof that rejected sources emitted no executable artifact.
3. Explicit runtime JIT and GC mode, native ABI, and untrusted-actor isolation receipts.
4. A real Actions job with executed build and guest steps. Zero-step jobs remain \`not_executed\`.
5. Independent verification of the claimed source head, checkout tree, guest hashes and workflow steps before certifying parity.

Do not adopt new syntax solely from these feature gates. These fixtures are portable candidate contracts, not proof that all backends currently implement closures or Option/Result.

## Explicit 35-blob compiler-subset mode (weaker than exact full-tree)

If full-tree Actions cannot start, a temporary carrier can assemble only the compiler/test files required for a particular guest smoke. **Every selected source file must match the original source Git blob SHA**, listed in a checked-in source lock manifest. This cannot be reported as complete source-tree CI. Use the same required CLI options plus:

```
--source-tree <actual-overlay-checkout-tree> \
--source-original-tree <original-full-source-tree> \
--source-blob-lock /path/to/source-checkout/tests/atto-rs242-source-blob-lock.tsv
```

The runner verifies both SHA identities independently, verifies the original source-head/tree metadata in the lock, checks every listed file's Git blob hash, and writes a distinct `source_blob_pinned_subset_not_full_tree` provenance classification with the original source tree and actual checkout tree recorded separately. It rejects a partial flag pair or fewer than 35 source blobs. Native AOT certification remains false in both modes.

## Linux x64 LLVM native candidate adapter

Build `target/release/atto-llvm` from the independently verified complete LLVM compiler checkout (see its `docs/native-aot.md`). Invoke the same runner with `--profile llvm-native --attoc /path/to/checkout/target/release/atto-llvm` and the same exact checkout/source/tree/receipt arguments. Subset mode is refused for this adapter.

All nine unchanged sources are required; currently unsupported positive syntax must fail the suite rather than be silently skipped. Each positive compiles twice, validates ELF64 x86-64 executable/PIE structure, runs the linked image directly, checks the exact representable process exit, empty streams, identical repeated artifact hashes and unchanged source. Different expected exits must not share an artifact digest. Five negative cases must produce stable diagnostics and no artifact. The ELF check is not an authenticity or loader proof. No full-i64 claim is made from a process exit code. The receipt remains explicitly non-certified: independent compiler provenance, dependency inventory, toolchain-free execution, guest JIT exclusion and CI evidence are outstanding. No new target is certified by adding this adapter.

## Forge Linux x64 native adapter

Use the independently built `forge_scalar` and explicit absolute C++ driver path:
`--profile forge-native --attoc /checkout/build/forge_scalar --cxx /usr/bin/c++`,
with the same full-tree identity arguments as LLVM. The documented Forge stage-0
CLI emits C++ and rejects unsupported source with status 2. The harness compiles
the generated translation unit using C++20, O2 and the checkout's include
directory; it verifies and executes the native ELF twice and requires identical
generated C++ and native image digests. The Forge guest prints an exact signed
i64 followed by one LF with exit zero and empty stderr. LLVM's exit-code oracle
is deliberately separate. The C++ driver binary hash is recorded; its dependency
chain, toolchain-free runtime and actual compiler provenance remain independent
qualification gates. All nine canonical cases must pass; no unsupported positive
is silently skipped. These adapters remain non-certifying smoke infrastructure.

## Native Rust and Cranelift profiles

The registry explicitly distinguishes Rust-to-Wasm (engine-dependent) from native
Rust, and includes native Cranelift. Both new native profiles are unexecuted and
have no runner adapter yet. The validator binds every profile name to its
backend, artifact kind and JIT policy. The nine scalar/closure/ADT and rejection
cases are smoke gates, not whole-application qualification: actors, ownership,
exceptions, scheduling, networking and standard library integration still require
independent executable evidence before release promotion.
