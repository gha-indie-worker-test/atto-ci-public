# Actor language host and language-neutral API/ABI v1 — candidate contract

**Status: PROPOSAL; not compiler-verified.** This extends [foreign boundary v1](ffi-boundary-v1.md), [compile-time reflection, explicit C layout and AOT-safe FFI](compile-time-reflection-ffi-layout-v1.md), [actor heaps, stacks and hot upgrade](../spec/27-actor-heaps-stacks-and-hot-upgrade.md), [TenantVM terminology](../spec/tenant-vm-terminology.md) and [actor execution classes](actor-execution-classes-v1.md). It does not expand the v1 foreign *call* ABI, admit guest-selected runtimes, or certify any backend. It answers two questions the existing contracts leave implicit:

1. Which `atto-source.*` frontends may host guest code in languages other than AttoLang inside an actor heap, and on what substrate?
2. Can a user write an actor in a non-Atto language and compile it against the Atto API/ABI, and what must that API/ABI guarantee for the result to be a real Atto actor?

Related specification and candidate reference repositories (non-certifying):
- [Actor extension negotiation and checkpoint interchange v1](actor-extension-negotiation-v1.md) and [atto-actor-abi.c](https://github.com/atto-lang/atto-actor-abi.c): stateless C17 manifest descriptors, 10-bit extension negotiation (`ATTO_ACTOR_POLYGLOT_V1`, `ATTO_ACTOR_PROXY_V1`, `ATTO_ACTOR_HOTLOAD_V1`, `ATTO_ACTOR_DURABLE_V1`), upgrade compatibility, and fenced durable proposal checks.
- [atto-polyglot-actors](https://github.com/atto-lang/atto-polyglot-actors): candidate C11 reference host (`<atto/actor.h>`) and pull-based in-process FFI bindings (`ATTO_ACTOR_POLYGLOT_V1`) for §4 below.
- [atto-proxy-workers](https://github.com/atto-lang/atto-proxy-workers) and [Polyglot actor guest contract v1](../architecture/polyglot-actor-guest-contract-v1.md): out-of-process framed IPC actor workers (`ATTO_ACTOR_PROXY_V1`) providing OS process confinement where an embedded in-process runtime cannot satisfy §2 rule 3.

## 1. The actor contract is language-neutral

An Atto actor is the tuple **(protocol, state schema, capabilities, effects/domain)** — not a source file and not a language:

1. **Protocol:** the typed `receives`/`sends` message contract (chapter 28 family, [typed actor message contracts](../proposals/TYPED_ACTOR_MESSAGE_CONTRACTS_V1.md), [contract schema v1](contract-schema-v1.md)).
2. **State schema:** the heap layout, field types and offsets declared by the code generation ([chapter 27 §3.3](../spec/27-actor-heaps-stacks-and-hot-upgrade.md)).
3. **Capabilities:** the supervisor-supplied immutable bindings ([foreign boundary v1 §Boundary separation](ffi-boundary-v1.md)).
4. **Effects/domain:** the execution-class, scheduler-domain and effect declarations ([actor execution classes](actor-execution-classes-v1.md), [scheduler domains](actor-scheduler-domains-v1.md)).

The **source language is a frontend detail**. Any frontend that can emit these four declarations, plus a heap-resident code generation, produces a first-class Atto actor regardless of what language the actor body was written in. Conversely, a frontend that cannot emit a declared state schema yields an actor whose hot upgrade fails closed today (chapter 27 §7), and this contract does not relax that.

## 2. Embedded language runtimes live inside the actor heap

Chapter 27 gives every actor incarnation exactly one private actor heap. A backend MAY embed a **language host runtime** — a Truffle `Context` on GraalVM, a CLR execution domain, a Wasm instance, a JS realm/Worker — as the substrate on which one or more actors execute. The embedding is governed by five rules:

1. **Charge.** All memory the embedded runtime retains for the actor (heaps, object graphs, bytecode caches) counts against that actor's `maxHeapBytes` budget, and is scrubbed and refunded at retirement under chapter 27 §1. A runtime region that escapes the budget is an admission failure, not a discount.
2. **Turn scope.** The runtime is reachable only during the actor's turn, under the same owner/turn fences as the heap. Background threads, timers and GC callbacks native to the host runtime do not become actor authority: they resume the actor only through a wake ticket, and their retained state is charged per rule 1.
3. **Confinement, fail closed.** Per [TenantVM rule 6](../spec/tenant-vm-terminology.md), a backend that cannot confine the embedded runtime — bounded memory and CPU, independent termination, adversarial execution evidence — denies admission. "It has a GC" and "it has threads" are not confinement.
4. **No authority.** The embedded runtime confers no foreign authority. Guest source cannot select the runtime, its version, or a native library behind it; the supervisor-supplied binding resolves those, exactly as [foreign boundary v1](ffi-boundary-v1.md) requires for foreign calls.
5. **Upgrade semantics.** The runtime instance is part of the incarnation's heap. A hot upgrade drains generation-N invocations before the runtime is replaced or migrated (chapter 27 §3.2–3.3); runtime-visible persistent state is either kept, migrated by the declared `migrate(N -> N+1)` function, or rejected. No live rebinding of a running runtime.

The embedded runtime is **below** the language-to-guest ABI, not a fourth peer of it: the host still validates import module, name, parameters, results, ABI version and memory contract as in [foreign boundary v1 §1](ffi-boundary-v1.md). A polyglot `Context` that runs several guest languages is one substrate implementing several language-to-guest ABIs.

## 3. Candidate guest-language matrix per frontend

Substrate names follow the [TenantVM per-toolchain mapping](../spec/tenant-vm-terminology.md#per-toolchain-implementation-mapping). This matrix is a candidate admission map, **not** backend certification; each cell still owes its own confinement and conformance evidence.

| Frontend | Host substrate | Candidate guest languages | Notes |
| --- | --- | --- | --- |
| `atto-source.java` | GraalVM / Truffle | Java plus any Truffle language (R, Python via GraalPy, Ruby, JS, LLVM-interpolated dialects); F# **not** here — F# is a .NET language | The only frontend whose substrate is natively polyglot; per-language Truffle implementations still need confinement evidence individually |
| `atto-source.net` | CLR / Native AOT host | C#, F#, VB and any language compiling to CLI | F# actors land here, not on GraalVM; AOT profile must state which CLI languages are precompiled vs. JIT |
| `atto-runtime.wasm`, `atto-source.wasmtime` | Wasm instance per actor | Any language with a sound Wasm target (C, Rust, Zig, Go, AssemblyScript, …) | Wasm's flat typed ABI is the natural language-neutral boundary; host functions must satisfy the ffi-boundary import validation |
| `atto-source.llvm`, `atto-source.cranelift` | Native process | C, C++, Rust and other native frontends | Native pointers exist but remain host-only authority per [hybrid actor memory v1](hybrid-actor-memory-v1.md) |
| `atto-source.js` | JS realm / Worker | JavaScript, TypeScript | Worker alone is not hostile-tenant containment (TenantVM mapping); fail closed until proven |
| `atto-source.forge` | Host registry + isolate admission | C/C++ family | Fail-closed untrusted guest admission already modeled |
| `atto-source.hdl` | — | — | Source-to-RTL; no actor execution, fail closed |

## 4. Foreign-language actors against the Atto API/ABI

A user writing an actor in a guest language (an F# actor on .NET, a Python actor via Truffle, a Rust actor on Wasm) compiles against the Atto API/ABI when all of the following hold:

1. **Protocol in the neutral type contract.** Message and reply types are expressed in the language-neutral contract surface ([contract schema v1](contract-schema-v1.md), [typed serialization](typed-serialization-methods-v1.md), TJSV parity), so a Java sender and an F# receiver agree without a shared source language.
2. **State in the actor heap.** Persistent state is declared schema and lives at actor-relative offsets (chapter 27; `Ref32`/`Offset32` rules of [hybrid actor memory v1](hybrid-actor-memory-v1.md)). A host-language object graph that the runtime pins outside the declared schema is charged per §2 rule 1 but is not addressable across the actor boundary.
3. **Registration and capabilities through the runtime.** Spawn goes through the actor registry and TenantVM admission ([actor registry v1](actor-registry-v1.md)); capabilities arrive only as supervisor-supplied bindings. The guest language never mints tenant or capability authority.
4. **Machine-readable ABI export.** The actor's exported surface is published in the generated contract artifacts ([generated header profiles v1](generated-header-profiles-v1.md): `.attoh` declarations, `.attoabi` contract), which is what a differently-languageed caller compiles against. The guest-language adapter implements those entry points; nothing else is ABI.
5. **Same conformance.** A foreign-language actor passes the chapter 27 and TenantVM conformance items — heap isolation between actors, turn-scoped access, retirement scrubbing, upgrade drain — exactly as a compiled Atto-source actor does. Language difference buys no exemption.

## 5. Contract hardening amendments

Concrete deltas this proposal asks existing documents to absorb, pending owner ratification:

1. **ffi-boundary v1:** add §2 rule 4's sentence that an embedded language-host runtime is below the language-to-guest ABI and confers no authority; no new boundary number is introduced.
2. **Chapter 27 backend mapping:** each row's substrate must additionally declare its confinement evidence per §2 rule 3 before a polyglot guest language is admitted on it.
3. **generated-header-profiles v1:** `.attoabi` gains a language-host profile descriptor (substrate identity, quota profile, admitted guest languages) so two frontends can verify they speak the same actor ABI.
4. **actor-execution-classes v1:** the `untrusted actor` domain is the admission point where §2 rule 3 confinement is checked for embedded runtimes.
5. **Vocabulary:** *language host* = the embedded runtime; *guest language* = a non-Atto language executing inside it; *foreign-language actor* = an actor whose body is written in a guest language. These are target vocabulary, not new keywords, mirroring the TenantVM naming discipline.

## 6. Conformance

1. Two actors on one substrate — e.g., a Truffle-embedded Java actor and a Truffle-embedded R actor in one TenantVM — write different values at the same heap offset and each reads back its own.
2. An embedded runtime's background thread retains memory past the actor's turn; the budget accounting shows the charge, and retirement refunds it exactly once.
3. A backend whose substrate cannot bound the runtime's memory denies admission of the polyglot guest language, and reports which rule failed.
4. A foreign-language actor (F# on .NET, Rust on Wasm) round-trips a typed message with an Atto-source actor through the neutral contract, with no shared source language.
5. A hot upgrade of a foreign-language actor drains generation N, migrates declared state, and rejects unconvertible queued mail, per chapter 27 §3.
6. Zero-step CI runs and source-free models are not guest-language evidence; each matrix cell needs executed conformance.

## 7. Status (2026-12-17)

| Item | Java/GraalVM | .NET | Wasm | LLVM/Cranelift | JS |
| --- | --- | --- | --- | --- | --- |
| Embedded-runtime charge/scrub rules (§2) | candidate | candidate | candidate | candidate | candidate |
| Confinement evidence for polyglot guest | outstanding | outstanding | outstanding | n/a (native) | outstanding |
| Foreign-language actor conformance | outstanding | outstanding | outstanding | outstanding | outstanding |
| `.attoabi` language-host descriptor | not implemented | not implemented | not implemented | not implemented | not implemented |