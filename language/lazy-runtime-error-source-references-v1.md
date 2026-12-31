# Lazy runtime error references and source provenance v1

**Status: PROPOSED / TARGET ONLY.** This document defines a cross-compiler target. It does not certify implementation or guest-runtime parity in any atto-source.* repository.

## 1. Purpose and scope

AttoLang runtime errors must be able to identify the original logical source file, source line/column, and resolved routine, including when the failing code has been AOT compiled, JIT compiled, optimized, inlined, deoptimized, or resumed on another scheduler carrier.

The runtime should expose a compact error-site reference instead of repeatedly serializing a full JSON object or formatting a long UUID. The reference must resolve to the exact source metadata for the artifact that produced it.

This contract applies to every compiler or source implementation in the atto-source.* family, present and future. Each backend owns its own frontend, IR, optimization and code-generation implementation. The contract does not require a shared parser, AST, MIR, optimizer, or runtime.

This document complements, and does not replace:

- [Chapter 07 — Errors and failure](../spec/07-errors-and-failure.md), which governs guest failure semantics.
- [Chapter 09 — Modules, packages, import resolution and AOT](../spec/09-modules-and-aot.md), which governs canonical source-unit identity and package paths.
- [Chapter 27 — Stable source identity, structured logs and AOT/JIT tracing](../spec/27-telemetry-source-identity-and-tracing.md), which governs stable routine/site IDs, trace context, descriptor tables, and JIT/AOT provenance.
- [Portable compiler diagnostics v1](compiler-diagnostics-v1.md), which governs source diagnostics emitted by the compiler rather than errors raised by executing guest code.

It does not change the semantics of throw, raise, panic, trap, Result, Option, cancellation, or supervisor escalation. Error metadata must never change the original error kind, nominal type, payload, propagation, or handling behavior.

## 2. Identity domains must remain separate

The following identifiers are not interchangeable:

| Identifier | Lifetime and scope | Meaning |
| --- | --- | --- |
| routine_id | Stable source identity | Logical callable, including its qualified package identity and overload signature |
| site_id | Stable source identity | Exact source site, maintained by the checked-in source identity registry described in chapter 27 |
| source_span_index | One immutable build/source-map bundle | Compact index into that build's source-span table; not an OpenTelemetry span ID |
| build_id | One exact compiled artifact/source mapping | Binds source metadata to the artifact and its source revision |
| code_generation_id | One runtime/JIT or dynamically instrumented execution generation | Identifies the version of generated/activated execution instrumentation; it is not a source identity |
| error_ref | One static or dynamic error site | Compact Base62 lookup key lazily rendered from error_site_index (AOT) or dynamic_site_index (runtime-generated code) |
| error_event_id | One individual failure occurrence, if needed | Distinguishes repeated occurrences; it is not an error-site or source identity |
| trace_id / span_id | Runtime tracing context | Standard distributed trace and span identities; never substitute them for source IDs |

Chapter 27's stable routine_id and site_id remain source-time identities. They MUST NOT be generated randomly by JIT compilation or regenerated for each execution. This proposal adds error_ref as a separate, compact runtime-facing reference.

For mechanism C, code_generation_id is a logical generation fence for a dynamically instrumented execution target. A runtime MAY advance it when probes are attached or replaced even if the host engine does not emit new native machine code. Conversely, a host JIT may recompile code without changing the Atto source identity; the new executable generation must still map to the same logical Atto origins. The ID names the code/instrumentation generation relevant to dynamic_site_index; it is not an assertion that machine code was necessarily emitted.

A line number is useful diagnostic metadata but is not a durable identity: inserting lines changes it. The stable site_id identifies the logical source site; the build-specific source map resolves that site to the exact file and line for a particular build. A source_span_index identifies a source byte range. An error_site_index identifies one semantic operation that can produce an error. Distinct error-capable operations MAY share a source span but MUST have distinct error_site_index values.

## 3. Source provenance contract

### 3.1 Canonical source unit

Every source location MUST refer to the verified logical source-unit identity selected by the chapter 09 resolver. For ordinary package source this is a normalized, package-relative, slash-separated path.

Absolute workstation paths, symlink aliases, drive letters, host working directories, and unverified filesystem paths MUST NOT become portable source identities. Source-path privacy policy may omit or redact the path in a distributed artifact, provided an authorized sidecar retains the mapping.

### 3.2 Source spans

Each compiler MUST preserve source spans against the exact original UTF-8 source bytes. The canonical source range is a zero-based, half-open byte interval: start_byte inclusive and end_byte exclusive. This aligns with the portable compiler-diagnostics contract.

Line is one-based. Column uses one-based Unicode-scalar positions in v1; it is not terminal display-cell width or grapheme-cluster count. The canonical machine location remains the UTF-8 byte range, so consumers can recompute other display encodings. CRLF bytes and Unicode boundaries must be handled consistently with the compiler-diagnostics contract. Line and column MUST NOT be reconstructed from generated native-code offsets, backend stack-trace text, or normalized text.

A source-span record must identify at least:

- the canonical source unit;
- the original source byte range;
- the resolved logical routine identity;
- the stable site_id when the location is a registered source site;
- the macro/generated-source expansion ancestry when applicable.

A compiler may use compact integer handles internally. It MUST retain enough immutable metadata to resolve those handles after optimization and code generation.

### 3.3 Routine identity

The routine name comes from semantic name resolution, not from the JIT's generated machine-code symbol, host-language method name, mangled linker symbol, or current stack frame.

The logical routine identity includes the qualified source/package name and the resolved overload signature. Generic specializations and JIT clones may have separate implementation/code-generation identities, but they retain the originating logical routine_id and site_id.

For a failure raised in a callee, the callee's failure origin remains primary. Caller frames are supplementary propagation/inlining information; they MUST NOT overwrite the original routine or source location.

### 3.4 Generated code, macros, and inlining

Generated and macro-expanded instructions MUST retain an origin chain sufficient to identify both the generated/definition location and the user invocation location. A backend MUST NOT collapse distinct macro invocations into one source site merely because they share a macro definition.

Inlining, specialization, tail-call transformation, code motion, deoptimization, and JIT recompilation MUST preserve the logical source origin of each error-capable operation. If the backend can report an inline stack, it SHOULD preserve the logical call-site chain as related frames.

If a location genuinely has no guest source origin (for example, an opaque foreign/native operation), the runtime reports an explicitly unknown/foreign origin plus the guest boundary callsite where available. It MUST NOT fabricate a guest line or routine name.

## 4. Compiler pipeline requirements

The source origin is captured before lowering and travels with the operation that can create or propagate a guest failure.

| Stage | Required information |
| --- | --- |
| Lexer/parser | Exact source-byte ranges and canonical source-unit identity |
| Name resolution/type checking | Logical routine identity, overload signature, macro/generated-source origin, stable routine_id/site_id association |
| HIR/MIR or backend-owned IR | A compact source-origin handle on explicit throw/raise/panic and every instruction that can create a checked/runtime guest error |
| Optimization | Preservation or deliberate composition of source origins through inlining, code motion, specialization, and control-flow rewriting |
| AOT emission | Immutable build_id-bound source file, routine, span, and source-site metadata |
| JIT compilation | Copy/retain the source-origin handle from the input Atto IR or bytecode; do not infer it from generated symbols or native PCs |
| Runtime/deoptimization | Map code-generation ranges to the original logical source origin and retain any required inline/deoptimization chain |

The source-origin handle is compiler metadata. User code does not need injected constants, annotations, or JSON objects at every error site.

The AOT/JIT boundary MUST carry the metadata needed by the JIT. A JIT compiler can know the file, routine and line because the frontend already recorded them and the JIT input IR preserves the source-origin handle. It does not need to reopen source files or reverse-engineer machine code.

Native debug information (for example, DWARF, LLVM debug metadata, IL sequence points, Wasm source maps, or engine source sections) may supplement the Atto source map. It MUST NOT be the sole source of portable Atto error identity, because debug information can be stripped, rewritten, or represented differently by each backend.

## 5. AOT artifact and source-map bundle

An AOT artifact MUST bind its source metadata to an immutable build_id and exact artifact/source revision. In v1, build_id is the SHA-256 digest of a canonical build-manifest document using JCS (RFC 8785) canonical JSON containing, at minimum, the final artifact digest, source-map bundle digest, source revision or source-tree digest, compiler identity and commit, target/ABI, and instrumentation profile. The manifest MUST NOT hash itself: compute artifact and source-map digests first, construct the canonical manifest, then compute build_id from the manifest bytes. Do not embed the resulting build_id into any artifact or sidecar bytes that were themselves hashed to produce that build_id. The loader/runtime binds the external build manifest to the loaded artifact by verifying its digests; if the artifact needs an embedded reference, use a non-self-referential manifest locator or artifact token. The metadata bundle contains logical file identities, routine identities, source spans, error-site descriptors, source-site registry references, and any backend code-range mappings needed for runtime/JIT diagnostics.

A simplified conceptual entry is:

    {
      "schema": "atto.runtime.source-map.v1",
      "source_span_index": 42,
      "error_site_index": 19,
      "file": "src/foo/bar.atto",
      "start_byte": 818,
      "end_byte": 842,
      "routine_id": "rid_...",
      "site_id": "sid_...",
      "routine_name": "package.module.routine"
    }

This is a metadata model, not a mandated physical file layout. A backend may emit the table in the artifact, a custom section, a sidecar, or a combination. If source paths are stripped from a production binary, the sidecar must be immutable, independently addressable, and bound to the exact build/artifact digest. A stale or mismatched sidecar MUST be rejected rather than used to report a plausible but incorrect line.

The build/source-map bundle should include a line-start index or equivalent so line and column can be derived without embedding repeated path and line strings in every instruction record. It MUST also contain an error-site table: error_site_index → semantic operation → source_span_index → source routine/site identity. This table is distinct from the span table because several failing operations can share one source span. Runtime-created sites extend a separate generation-scoped table rather than mutating an immutable AOT source map.

## 6. Lazy compact error references

### 6.1 Runtime behavior

The compiler preserves compact source-origin metadata, but it does not need to pre-generate a printable UUID or serialize JSON for every possible error site.

Each error-capable guest operation known at build time receives a compact error_site_index in the build's immutable metadata. The index is assigned before optimization from the original semantic source operation and is carried through optimization, inlining, and code generation. Distinct error-capable operations MUST have distinct indexes even when they share a source_span_index. Genuinely runtime-generated code does not mutate this AOT table; its error-capable dynamic operations receive a dynamic_site_index in the code-generation-scoped metadata described in mechanism C.

When an error is actually created, the runtime obtains the embedded error_site_index (AOT code) or dynamic_site_index (runtime-generated code) from the failing operation and lazily renders error_ref as Base62 of that index. It does not hash or serialize JSON, generate a random UUID, walk the host stack, query a database, or rediscover the source line. The source descriptor and source map were emitted by the compiler for AOT code, or registered in the generation-scoped table for dynamic code; only the compact textual representation is materialized when an error reference must be exposed. The same static error site in the same build produces the same error_ref; a dynamic site additionally requires code_generation_id.

The reference identifies an error site, not an individual event. If per-occurrence identity is required, attach a separate error_event_id. An implementation MAY cache the rendered bytes/string, but that cache is an optimization, not a semantic requirement. Ordinary successful execution MUST NOT pay for Base62 formatting, JSON construction, registry lookup, or error-event allocation merely to preserve source provenance.

The primary error_site_index identifies the guest operation that turns execution into a failure: an explicit throw/raise/panic operation, a failing checked operation, or a runtime intrinsic that raises a guest failure. Merely constructing an Error value that is returned or stored as ordinary data is not itself a failure event; its construction location MAY be retained as supplementary metadata. A rethrow preserves the original failure origin and MAY append the rethrow location as a related frame. Propagation, catch, actor supervision, and task boundaries MUST preserve the primary origin.

### 6.2 Artifact-scoped Base62 reference

The default v1 reference for AOT/build-known code is artifact-scoped: the runtime renders the build-assigned unsigned 64-bit error_site_index in Base62 only when an error reference needs to be exposed. For genuinely runtime-generated code, it renders the generation-assigned dynamic_site_index instead. Index zero is reserved for no source attribution and MUST NOT be allocated to a valid error site. The canonical alphabet is 0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ; encoding is case-sensitive, shortest-form, and has no leading zeroes except for the reserved integer zero. A recommended textual form is er_<base62-index>.

A 64-bit index needs at most 11 Base62 characters (plus any textual prefix). Base62 is reversible integer encoding, not hashing, compression, or encryption. The token is a lookup key; it does not contain the JSON payload. Decoders MUST reject invalid characters, overflow, and noncanonical encodings.

Resolution uses (build_id, error_ref) for compile-time/AOT error sites. A dynamically generated error site additionally requires code_generation_id; its metadata is held in the generation-scoped source table and the key is (build_id, code_generation_id, error_ref). The resolver reconstructs fields such as file, line, column, routine name, routine_id, site_id, and source_span_index when those fields exist. For genuinely runtime-created source, it returns the declared virtual source URI/name and must not fabricate a repository file, line, or routine. The build_id is mandatory because the same index or stable site_id can resolve to different source metadata in different source revisions. The short error_ref alone is not globally unique and MUST NOT be exported as a standalone identifier.

If a transport cannot carry build_id alongside error_ref, it MUST use an explicitly provisioned global registry alias. Such an alias is a lookup key, not a secret or capability; sequential aliases MUST NOT be treated as authorization.

### 6.3 Optional database or Redis registry

A persistent registry MAY mirror build manifests and error-site mappings into a database or Redis so external services can resolve references without fetching the sidecar. It is optional: resolution through the immutable build/source-map bundle is the baseline and MUST work without a database. A relational implementation may allocate a global 64-bit primary-key alias and render it in Base62. Static-site uniqueness is (registry_namespace, build_id, source_map_generation, error_site_index); dynamic-site uniqueness is (registry_namespace, build_id, code_generation_id, dynamic_site_index). Do not use source_span_index as the unique key when multiple error sites can share one source span.

The persistent row maps the compact key to a versioned structured record, for example:

    {
      "schema": "atto.runtime.error-site.v1",
      "build_id": "build-digest",
      "code_generation_id": null,
      "error_ref": "er_1Z",
      "file": "foo/bar",
      "line": 55,
      "column": 3,
      "routine_name": "routine",
      "routine_id": "rid_...",
      "site_id": "sid_..."
    }

Concurrent registry writers for the same static or dynamic error site MUST converge on one alias through an atomic get-or-create/unique-key operation using the appropriate uniqueness key above. If content fingerprints are used for deduplication, the registry MUST compare the complete canonical key after a fingerprint match. A truncated hash MUST NOT be treated as reversibly decodable or collision-free.

The guest error path MUST NOT perform unbounded network I/O, blocking database calls, disk writes, remote Redis operations, or unbounded stack walking. The preferred design is to carry integer error_site_index in the error envelope and persist/replicate its mapping through a bounded asynchronous registry/export path. A hard-real-time or supervisor CONTROL path MUST use preallocated/bounded metadata; it MUST NOT allocate a string, wait for Base62 formatting, acquire an unbounded lock, or wait for registry availability. Text formatting can be deferred until after the critical/real-time path. If a fixed-size representation is required, use bounded integer/build/generation fields.

The persistent registry is an index/cache over the authoritative build/source metadata, not permission to guess missing source locations. Registry outage MUST NOT change the guest failure's kind, payload, or propagation semantics. The artifact-scoped reference remains resolvable from the build-bound source map.

## 7. Coexisting tracked, compile-time and runtime instrumentation

AttoLang supports the following **three coexisting instrumentation mechanisms**. This three-part model is canonical across the atto-source.* compiler family. All three can be active in one execution, but their identities and lifetimes remain distinct. None may overwrite, impersonate, or silently replace another.

| Mechanism | Lifetime | Responsibility | Identity |
| --- | --- | --- | --- |
| **A. VCS-tracked instrumentation** | Persistent | Developer-authored logging/tracing calls, explicit annotations and stable IDs committed to Git | Stable routine_id / site_id |
| **B. Compile-time generated instrumentation** | Build-scoped | The Atto compiler automatically inserts probes for statements, calls, blocks, routine entry/exit, and error sites | build_id + descriptor_index |
| **C. Runtime/JIT-generated instrumentation** | Generation-scoped | Dynamically introduce probes, activate/attach instrumentation, or instrument runtime-generated code | build_id + code_generation_id + dynamic_site_index |

A remains stable across executions and builds, subject to governed source-identity migration. B does not require developers to maintain every probe in Git. C is optional and backend/profile-dependent; it is not a prerequisite for A or B.

### 7.1 VCS-tracked source instrumentation

Developers may explicitly author logging, tracing and instrumentation calls or declarations in .atto source and commit their stable identities to version control. Examples include explicit log/trace calls, routine annotations, statement anchors, and source-controlled site registry entries.

- A tracked routine/site uses the stable routine_id / site_id contract from chapter 27.
- The ID is stable across builds and executions, subject to the governed source identity and explicit move/rename migration rules.
- Prefer the checked-in .atto.telemetry.ids.toml registry (or its future versioned equivalent); an explicit inline identifier/annotation may be used only where its grammar and profile are admitted.
- The author-controlled event name and semantic payload remain the developer's contract. Explicit application log/trace events and generated execution probes are distinct event categories. A statement probe around an explicit log call MAY coexist with the application log event; the compiler MUST NOT synthesize a second application-log event or infer duplicate user events by matching message text.
- Tracked logging/tracing calls remain valid when automatic statement/call/block instrumentation is disabled. They are an independent, source-authored lane.

These records are the durable, reviewable audit trail. They are not generated anew by a JIT and are not per-invocation IDs.

### 7.2 Compile-time generated instrumentation

A compiler MAY synthesize instrumentation descriptors for source operations selected by a build or instrumentation profile, without requiring developers to add a logging call at every statement, call, or block. This is mechanism B and MUST work without enabling a runtime JIT. The descriptor_index is meaningful only with its build_id and is not a globally stable source ID.

Candidate instrumentable categories include:

- routine entry/exit;
- source statement execution;
- call-site entry/return;
- lexical or control-flow block entry/exit;
- explicit throw/raise/panic and checked/runtime failure sites;
- suspension/resumption, actor-turn and selected lifecycle boundaries.

The compiler assigns compact descriptor indexes while compiling the exact artifact. These indexes are build-scoped implementation details, not durable global source IDs. They are resolved through the immutable (build_id, source map) bundle. When an operation already has a tracked site_id, the descriptor MUST refer to that identity instead of minting a conflicting stable identity. Otherwise the generated descriptor references its source-span/routine origin and remains scoped to the build.

For reproducibility, descriptor ordering and metadata emission SHOULD be deterministic for a fixed source tree, compiler, target and instrumentation profile. Rebuilding under a different compiler/profile or after source edits may produce different descriptor indexes; consumers MUST use build_id rather than assuming descriptor-index stability.

Compile-time instrumentation can be emitted as static calls, guarded branches, patch points or backend-native probes. It does not require a JIT. An AOT build may include no probes, tracked-only probes, or a declared set of generated probes according to its explicit build profile.

### 7.3 Runtime/JIT-generated instrumentation

A runtime MAY dynamically introduce, attach, activate, or retire probes after program startup, or instrument runtime-generated code. This is mechanism C and is optional per backend and execution profile.

- A dynamic site receives an identity scoped to (build_id, code_generation_id, dynamic_site_index). The dynamic_site_index is allocated once within that generation and MUST NOT be reused until the generation is retired and every event/reference that can name it has been safely fenced.
- code_generation_id identifies the generation of the dynamically instrumented execution target. It MUST be unique within the exported (build_id) namespace for as long as events or references from that generation may still arrive. If a runtime uses a process-local counter, the runtime-instance identity MUST be folded into code_generation_id; values MUST NOT be recycled while old records can still be resolved. A runtime MAY advance this logical generation when probes are attached/replaced even if the host engine does not emit new native machine code. Host JIT recompilation, code replacement, and instrumentation attachment must preserve an unambiguous mapping to the relevant generation.
- When an instrumented operation has a known Atto origin, its dynamic descriptor MUST retain build_id, routine_id, site_id where present, source_span_index, and error_site_index where applicable. The dynamic ID identifies the runtime-generated probe; it does not replace the original source identity.
- When code is genuinely created at runtime and has no checked source origin, the runtime MAY assign a generation-scoped dynamic identity and a declared virtual source URI/name. It MUST NOT fabricate a repository file, line, or routine.
- Retired code/instrumentation generations MUST remain distinguishable from later generations. Stale events from retired generations MUST be rejected or explicitly marked stale; they MUST NOT resolve through a newer source map.
- Dynamic attach/detach, recompilation, deoptimization, and safe retirement MUST NOT change guest return values, error types, ownership, actor ordering, or other language semantics.
- Activating a probe already emitted by mechanism B does not create a new source identity; it activates the existing (build_id, descriptor_index). If the runtime injects a new probe or instruments newly generated code, it uses mechanism C and the dynamic identity above.

A host JIT is one possible mechanism for C, not a prerequisite. A runtime may also dynamically instrument an interpreter dispatch loop, eligible AST nodes, a bytecode VM, or emitted host-language code. A debugger/inspector API may provide useful dynamic hooks, but pause/stop semantics and overhead must be considered. A backend that cannot support a category in a particular profile MUST report that category as UNSUPPORTED or NOT_APPLICABLE rather than claim it from host-runtime feature availability alone.

### 7.4 Unified event envelope

Tracked calls, compile-time generated probes and runtime/JIT-generated probes SHOULD feed one bounded event envelope. A conceptual record is:

    {
      "schema": "atto.instrumentation-event.v1",
      "kind": "statement",
      "instrumentation_mechanism": "compile_time",
      "event_name": "statement.executed",
      "build_id": "build-digest",
      "code_generation_id": null,
      "routine_id": "rid_...",
      "site_id": null,
      "source_span_index": 42,
      "error_site_index": 19,
      "descriptor_index": 17,
      "dynamic_site_index": null,
      "error_ref": null,
      "trace_id": "…",
      "span_id": "…"
    }

Fields that do not apply are absent or null according to the versioned transport schema. instrumentation_mechanism is one of tracked, compile_time, or runtime_jit and identifies A, B, or C respectively. The example is illustrative, not an already implemented wire format.

The identity fields serve different purposes:

| Origin | Identity carried |
| --- | --- |
| Explicit VCS-tracked log/trace/source site | Stable routine_id and/or site_id |
| Compile-time synthesized probe | build_id + descriptor_index + source origin |
| Runtime/JIT-generated or runtime-attached probe | build_id + code_generation_id + dynamic_site_index + source origin when known |
| Lazy AOT error-site reference | error_ref + build_id |
| Lazy dynamic error-site reference | error_ref + build_id + code_generation_id |
| Individual occurrence, when needed | Separate error_event_id |
| Distributed trace context | W3C trace_id / span_id |

An implementation may expose compact Base62 renderings for descriptor/index references at an external boundary. For lazy error references, Base62 encodes error_site_index, not source_span_index or an arbitrary event descriptor. The short error_ref MUST travel with build_id; runtime-created source also requires its source/code generation identity. Base62 is an encoding of an integer, not a hash, encryption, or replacement for source-map lookup.

Instrumentation profiles SHOULD be able to select A, B, and C independently. Their exact CLI/config syntax is backend/profile-specific until separately standardized. Disabling generated probes MUST NOT disable explicit source-authored logging/tracing calls unless the developer explicitly disables those calls through the ordinary logging API policy. The same execution MAY emit an explicit application event and a separately typed statement/call/block probe at the same source location. The runtime MUST NOT deduplicate them by message text, line number, or coincidental payload equality.

Instrumentation must preserve normal expression evaluation. Turning off a recorder must not silently skip side effects in ordinary call arguments. Any lazy field capture or conditional evaluation needs an explicit language/API contract. Event queues, field sizes, sampling, formatting and export remain bounded; exporters must never execute on critical guest or supervisor CONTROL paths.

## 8. Backend-specific mechanisms and honest capability boundaries

The portable requirement is the event/identity contract above, not dependence on a particular host JIT. A backend may implement probes in its own Atto IR, AST, bytecode, emitted CIL/JS/Wasm/native code, or runtime dispatch loop. It MUST NOT claim guest-level instrumentation merely because the host runtime can profile its own methods.

### 8.1 Java / GraalVM

For an Atto implementation built on Truffle, the preferred integration is Atto-owned InstrumentableNode implementations with correct SourceSection values and semantic tags. Truffle's Instrumenter can attach and dispose execution listeners/event nodes for supported source sections; the language must expose instrumentable nodes and tags for the requested event categories. This instruments Atto guest execution and does not depend on the Graal JIT inventing source identities. Whether a particular event category remains available after compilation or in Native Image MUST be verified for that exact Truffle/GraalVM profile.

For a non-Truffle JVM execution path, Atto can emit probes into its own generated bytecode for mechanism B. Mechanism C MAY use the Java Instrumentation API or JVMTI agent to transform or retransform eligible loaded classes when the JVM and deployment configuration permit it. Retransformation is optional, requires the relevant agent capability, and active frames continue running their prior bytecode; newly invoked methods use the transformed definition. Attach/retransform operations MUST run on a trusted management/control path, never synchronously inside a guest error handler, real-time section, or supervisor CONTROL path. Any host-Java transformation MUST retain a separate map to Atto build/source identities. JVM JIT compilation alone does not infer Atto statement/call/block semantics or create Atto source IDs.

For GraalVM Native Image or another sealed AOT profile, do not assume a JVM JIT, Java-agent attach, JVMTI retransformation, or runtime code generation is available. Mechanisms A and B remain possible through tracked calls and statically emitted probes/precompiled variants. Mechanism C is unsupported unless a separate Native Image-specific implementation and executed proof establish otherwise.

### 8.2 .NET / CLR

The Atto .NET compiler/runtime may insert probes into its own emitted CIL and map them back to Atto source spans. This is the portable baseline for CIL execution and does not require the CLR to invent Atto instrumentation.

For a JIT-enabled CLR deployment, mechanism B can be implemented by inserting probes into Atto-emitted CIL and preserving the Atto source map. Mechanism C MAY use the unmanaged CLR Profiling API to provide replacement IL before JIT compilation or request ReJIT for already loaded methods, where the selected runtime supports it and ReJIT is enabled. ReJIT is an explicit profiler request, not automatic CLR behavior. It affects future invocations, not frames already executing, and a request may suspend the runtime and trigger garbage collection. It MUST be requested from a dedicated profiler/controller thread, never synchronously from a guest error path, real-time section, or supervisor CONTROL path. The profiler MUST preserve Atto build/source identities and fence stale code generations.

For .NET Native AOT, the application has no runtime JIT and does not support runtime code generation such as System.Reflection.Emit. Mechanisms A and B remain possible through tracked calls and statically emitted probes/precompiled variants. Mechanism C via CLR ReJIT is unsupported in Native AOT and MUST NOT be assumed; any alternative dynamic mechanism needs a separate profile specification and executed proof.

### 8.3 JavaScript

The JavaScript backend does not need to depend on the JavaScript engine's JIT for mechanisms A or B. If Atto executes through an AST/interpreter/dispatch loop, its own nodes can retain source origins and emit Atto events. If Atto transpiles to JavaScript, its own code generator can insert guarded calls and emit the canonical Atto source-map/descriptor bundle.

Mechanism C may be practical in V8-backed profiles, but the exact capability must be chosen carefully. The V8 Inspector/Chrome DevTools Protocol exposes debugger breakpoints, exception pause controls, instrumentation breakpoints, and precise coverage. V8 precise coverage can collect function or block-level execution counts; this is coverage/counter data, not a generic per-statement streaming event callback. V8 documents that enabling precise coverage prevents optimized code from running while coverage is active, and it introduces material overhead. Debugger breakpoints pause guest execution and are suitable for interactive debugging or bounded diagnostic sessions, not as an assumed low-overhead always-on event pipeline. An embedded V8 host may investigate supported embedder/debugger hooks, but must prove the precise V8 version, embedder API, execution mode, overhead, and safe attach/detach behavior.

A JavaScript source map by itself is only a mapping; it does not instrument execution. Host JS stack traces and V8 optimization behavior are supplementary and cannot replace Atto source provenance. Runtime-created JS or Atto code may use generation-scoped IDs only where its source origin and lifecycle can be tracked.

A restricted transpiler/interpreter subset may not expose all statement, call, block, async, actor-turn, or error hooks. The backend MUST mark unsupported categories as UNSUPPORTED/NOT_APPLICABLE for that exact mode rather than guessing from JS line numbers or claiming full instrumentation from source maps alone. Explicit VCS-tracked Atto log/trace calls remain independently supportable.

### 8.4 Other backends

| Backend | Suitable implementation path | Dynamic instrumentation boundary |
| --- | --- | --- |
| LLVM native | Attach Atto origins to frontend/IR operations; synthesize guarded probes and descriptor tables during IR lowering; use debug metadata only as supplementary host data | Optional LLVM ORC/JIT or supported patch-point profile; sealed AOT remains statically instrumented |
| atto-source.cranelift | Carry Atto SourceLoc plus canonical Atto source-origin handles through its own IR and code emission | Optional Cranelift JIT generation-scoped probes; a SourceLoc alone is not the full portable source map |
| Forge | Attach origins to Forge IR and emitted code; synthesize probes at its own statements/calls/blocks | Only where Forge's own JIT/dispatch mechanism and retirement model are implemented and verified |
| Wasm | Emit source maps/custom sections and explicit host-call or in-module guarded probes | Browser/Node engine JIT is not controllable Atto JIT; dynamic hooks require an explicit Atto/Wasm runtime ABI |
| atto-source.rs | Preserve Atto spans through its independent frontend/IR and emitted descriptors | Optional separately implemented JIT or runtime hooks; Rust host debug locations are not guest identity |
| HDL | Use elaboration/source-location metadata for supported simulation/diagnostic events | Runtime tracing depends on simulator/target capabilities; do not imply native software JIT support |
| Realtime profile | Preallocate bounded descriptor/event storage and use statically admitted probes | Dynamic instrumentation is prohibited unless separately proven bounded, allocation-free, nonblocking and within latency budgets |
| Self-hosted Atto | Preserve the same source-origin and identity model through Atto-owned frontend/runtime metadata | Must declare which interpreter/compiler tiers can dynamically instrument themselves |

These are implementation options, not declarations of present support. Each backend must test its actual mode, including AOT/JIT/NativeAOT/interpreter distinctions, and publish capabilities separately.

### 8.5 Authoritative platform references

The mechanisms above are grounded in these platform contracts; they do not transfer platform capabilities to Atto automatically:

- [GraalVM Truffle instrumentation](https://www.graalvm.org/latest/graalvm-as-a-platform/implement-instrument/) documents source-section filters and tags; [Truffle Instrumentation API](https://www.graalvm.org/truffle/javadoc/com/oracle/truffle/api/bytecode/Instrumentation.html) documents runtime-enabled instrumentation operations.
- [Java Instrumentation API (JDK 26)](https://docs.oracle.com/en/java/javase/26/docs/api/java.instrument/java/lang/instrument/Instrumentation.html) documents class-file transformers and optional retransformation; active frames continue executing the original method body.
- [CLR profiling overview](https://learn.microsoft.com/en-us/dotnet/framework/unmanaged-api/profiling/profiling-overview) documents managed IL instrumentation; [RequestReJIT](https://learn.microsoft.com/en-us/dotnet/framework/unmanaged-api/profiling/icorprofilerinfo4-requestrejit-method) documents that ReJIT affects future invocations and may suspend the runtime/trigger GC.
- [.NET Native AOT limitations](https://learn.microsoft.com/en-us/dotnet/core/deploying/native-aot/) document that Native AOT does not use a runtime JIT and does not support runtime code generation such as System.Reflection.Emit.
- [V8 JavaScript code coverage](https://v8.dev/blog/javascript-code-coverage) documents best-effort and precise function/block coverage, including performance tradeoffs; [V8 Inspector protocol](https://chromedevtools.github.io/devtools-protocol/tot/Debugger/) documents breakpoint and instrumentation-breakpoint APIs.

## 9. Error payload and presentation

A runtime error may carry the compact error_ref plus the original error type/code and payload. It SHOULD avoid allocating a full JSON document or formatting the routine name and path until a consumer requests a human-readable diagnostic or an exporter needs structured fields.

A decoded diagnostic may expose:

- file: canonical source-unit path, subject to path privacy;
- line and column: one-based source display coordinates;
- routine_name: resolved qualified Atto routine name;
- routine_id and site_id: stable source identities;
- source byte range: exact original-source offsets;
- build_id: source-map/artifact version;
- code_generation_id and inline frames: supplementary generated-code provenance when relevant.

The error_ref MUST NOT replace the original Error object's nominal identity, cause, payload, or failure channel. A failure raised in a helper retains the helper as its primary origin; the caller stack is additional context. A rethrow preserves the original origin and may add a rethrow frame.

Do not confuse error_ref with trace_id, OpenTelemetry span_id, a compiler diagnostic code, an actor generation, or a unique error_event_id. Do not use source IDs as high-cardinality metric labels.

## 10. Backend independence and repository coverage

Every repository whose name matches atto-source.* must either implement this contract for the source/runtime modes it supports or publish an explicit NOT_APPLICABLE/UNSUPPORTED status with a reason and the exact scope excluded. Presence of a repository, a source map, a host stack trace, or an unexecuted CI job is not evidence of conformance.

The current atto-source.* repository family includes:

| Repository | Backend/source implementation | Required adaptation target |
| --- | --- | --- |
| atto-source.java | Java / GraalVM / Truffle | Preserve Atto source sections and logical origin through AST execution, Truffle compilation, deoptimization and any admitted JIT tier |
| atto-source.llvm | LLVM native | Carry explicit Atto origin metadata through LLVM IR and native code ranges; LLVM debug metadata is supplementary |
| atto-runtime.wasm | Wasm | Preserve source origins in module/custom-section or sidecar mappings; engine JIT behavior is not automatically Atto JIT behavior |
| atto-source.forge | Forge | Carry source origins through Forge IR, optimization and native assembly/code-generation maps |
| atto-source.net | .NET | Preserve Atto origin in compiler IR, emitted IL/NativeAOT metadata and sequence-point/source-map tables; do not assume dynamic CIL generation |
| atto-source.cranelift | Cranelift | Preserve Atto origin through Cranelift IR and emitted code maps; SourceLoc alone is not a substitute for the canonical Atto table |
| atto-source.rs | Rust source compiler | Preserve origins through its independent frontend/IR and object/JIT emission; do not confuse Rust host-source locations with Atto guest locations |
| atto-source.js | JavaScript | Emit source maps plus canonical Atto origin metadata; host JavaScript stack traces are supplementary |
| atto-source.hdl | HDL-oriented source implementation | Preserve the Atto source and elaboration origin wherever executable/generated HDL diagnostics are supported |
| atto-source.realtime | Real-time source/runtime profile | Preserve the same origin contract using bounded/preallocated metadata; no blocking registry access or unbounded allocation on real-time paths |
| atto-source.atto | Self-hosted Atto implementation | Implement the same source-origin and error-reference contract without assuming another backend's internal representation |

This table is a repository coverage inventory, not a claim that every listed repository currently implements a general-purpose compiler, JIT, or guest runtime. Applicability must be declared honestly. New atto-source.* repositories inherit the contract.

No backend is required to use the same internal IR or debug format. Each backend independently implements an adapter from its own source/IR representation to the same external source-origin and error-reference behavior.

## 11. Cross-backend conformance requirements

The feature remains NOT VERIFIED until each applicable backend has independently executed positive and negative guest tests against the same source fixtures and semantic expectations. The machine-readable target matrix is [conformance/lazy-runtime-error-source-references-v1.json](../conformance/lazy-runtime-error-source-references-v1.json). Use the same fixtures and versioned manifest in every applicable atto-source.* repository: atto-source.java, atto-source.llvm, atto-runtime.wasm, atto-source.forge, atto-source.net, atto-source.cranelift, atto-source.rs, atto-source.js, atto-source.hdl, atto-source.realtime, and atto-source.atto. Each repository MUST declare A, B, and C support separately for each actual execution profile. A category marked NOT_APPLICABLE or UNSUPPORTED needs a concrete reason; an untested category is NOT_EXECUTED, not a pass.

| Case | Required observation |
| --- | --- |
| Basic source location | An error in a named routine resolves to the exact package-relative file, line, column and qualified routine name |
| Distinct error sites | Two error-capable operations in one routine resolve to distinct error_site_index/error_ref values even if they share one source_span_index |
| Repeated occurrence | Repeated failures at one site reuse the same error_ref within the same build |
| Callee origin | A failure raised by a helper retains the helper's origin; caller frames remain supplementary |
| Line movement | Editing lines changes build-specific line resolution without corrupting stable routine_id/site_id |
| Different builds | A reference from build A cannot accidentally resolve through build B's source map |
| Optimization/inlining | Optimized and unoptimized execution resolve to the same logical source origin; inline ancestry is preserved when available |
| JIT/deoptimization | JIT compilation, deoptimization and recompilation retain the original Atto file/routine/span; generated native symbols never become the logical routine name |
| Async/actors | Scheduler migration, concurrent actor turns and resumed continuations preserve origin independent of OS thread/carrier |
| Macros/generated code | Definition and invocation origins remain distinguishable; ambiguous or stale mappings fail closed |
| Unicode/line endings | UTF-8 byte ranges, Unicode columns and CRLF source bytes resolve consistently |
| Stripped artifacts | A matching source-map sidecar resolves a stripped artifact; wrong digest or stale mapping is rejected |
| Registry concurrency | Concurrent first failures at one site converge on one mapping and do not create duplicates |
| Registry outage | The guest error still propagates unchanged and retains an artifact-scoped reference |
| Realtime/CONTROL | Error reporting does not perform blocking I/O, unbounded allocation, or delay a critical CONTROL path |

Additional mechanism-specific tests:

- **A — VCS-tracked:** tracked routine/site IDs remain stable across rebuilds and line movement; explicit log/trace calls still work with B and C disabled; moving/copying a source site follows chapter 27 registry rules and duplicate identities fail closed.
- **B — compile-time generated:** routine/statement/call/block/error probes are emitted in an AOT build with runtime JIT disabled; descriptor indexes resolve only with the matching build_id; the compiler does not need to commit every generated probe to Git; disabling B does not suppress A.
- **C — runtime/JIT-generated:** dynamic attach/detach or runtime-generated code creates generation-scoped identities; stale-generation events cannot resolve through a newer code map; no guest semantics change; attach/recompile is never synchronously initiated from an error, real-time, or CONTROL path. V8 Inspector coverage and breakpoints are tested as separate diagnostic modes, not as proof of a low-overhead event stream.
- **Coexistence:** A, B, and C can be enabled together without identity collision or accidental duplicate application-log events; the event category records which mechanism produced each record.
- **No-JIT baseline:** A and B pass in an AOT-only/NativeAOT profile with C explicitly disabled or unsupported. C is not a universal cross-backend release gate.

Every evidence record must bind the exact compiler repository and commit, source fixture bytes, build/source-map digest, target artifact digest, backend/target, runtime version, instrumentation profile, and executed test steps. Statuses must distinguish PASSED, FAILED, UNSUPPORTED, NOT_APPLICABLE and NOT_EXECUTED. A failed/cancelled Actions job with zero executed steps is NOT_EXECUTED, not a compiler failure or a pass.

## 12. Implementation sequence

1. **Frontend provenance:** verify exact source spans, canonical source-unit IDs, logical routine identity and macro/expansion ancestry in each compiler's own frontend.
2. **IR preservation:** attach compact source-origin handles to error-capable operations and preserve them through all transforms, including inlining and JIT specialization.
3. **AOT source map:** emit build-bound file/routine/span metadata and an immutable sidecar or artifact section; validate digest matching and path privacy.
4. **Runtime error reference:** materialize Base62 error_ref only on the error path, reuse/cache it for repeated occurrences, and preserve primary error origin through propagation.
5. **Optional persistent registry:** mirror mappings to the selected DB/Redis registry with atomic deduplication and asynchronous/bounded persistence.
6. **Cross-backend evidence:** run the same fixture corpus independently in every applicable atto-source.* implementation; publish per-backend results and exact commit/artifact receipts.

The first milestone is accurate source attribution and artifact-scoped references in one backend. It does not establish universal parity. Each additional backend must independently implement and verify the same contract before being reported as supported.
