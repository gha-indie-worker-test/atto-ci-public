# Unified annotations and attributes v1

**Status: OWNER-APPROVED DESIGN DIRECTION / TARGET / NOT COMPILER-VERIFIED (2026-12-15).** Detailed rules below are the first implementation contract; no backend support is inferred from this document.

## 1. One system, three spellings

Atto combines typed Java-style annotation metadata, retention and processors with Rust-style conditional compilation, directives, derive and procedural transformations. All resolve to one versioned, typed attribute registry; spelling does not grant extra authority.

```atto
@deprecated("Use connect_async")
fnc connect() -> void { }

#[cfg(test)]
define module Tests {
  #[test]
  fnc smoke() -> void { }
}

#![deny(unsafe)]
#[derive(Debug, Clone), align(64)]
define struct Packet {
  int id;
}
```

Examples are independent source fragments, not one file; built-in availability and argument signatures are individually gated. Outer `@name`, `@name(...)`, `#[name]`, and `#[name(...)]` attach to the immediately following admitted declaration. Brackets allow a comma-separated list; inner `#![...]` attaches to the enclosing file/module/type/callable at the start of its body, before ordinary contents. Package-wide policy is an authenticated package configuration or explicitly designated package root, not any arbitrary file. Inner applicability is separately declared; inner attributes cannot modify an already-parsed declaration header. No arbitrary statement/expression placement in the first profile. Attribute lists use the existing expression/type/name grammar, with colon named runtime-style arguments and separate named generic arguments. Attribute expressions are restricted by phase; they are not arbitrary runtime evaluation.

### Sigil compatibility

[Callback parameter annotations](callback-parameter-annotations-v1.md) use the formal parameter position. For example, `@once Fnc callback` declares an invocation obligation. The local statement `int @once = 1;` declares a constant named `once`. Reject untyped `@once = 1;`. Keyword `const once = 1;` retains inference.

Preserve [local binding v2](../spec/27-implicit-const-and-const-mut.md): `Voltage @voltage = 12 V;`, `@ voltage: Voltage = 12 V;`, `@mut buffer = [1, 2];`, `int @ x = 5;` and `val mut` (one redundancy warning) retain their meanings. Preserve `#ready` and the existing symbol grammar. Recognize contiguous `#[` and `#![` only outside strings/comments and in admitted attribute positions. No global token replacement. Use declaration grammar, not whitespace, name lookup, or a known-annotation list, to distinguish a complete const declaration from a prefix annotation followed by a valid declaration. A syntactically ambiguous form is rejected with a suggestion to use bracket attributes and explicit const; never silently change binding mutability. Parse nested argument delimiters and string/comment content using actual lexer tokens. Unknown attributes must not silently become const declarations. Formatter preserves the chosen spelling, source order and argument expressions, normalizes existing const sigil according to its contract, and round-trips semantic AST and diagnostics.

## 2. Typed declarations and metadata

Candidate source syntax:
```atto
@retention(#runtime)
@target(#class, #method)
define annotation RequiresPermission {
  Symbol permission;
  bool audit = true;
}

@RequiresPermission(#filesystem, audit: true)
fnc read_document() -> void { }
```

The example annotation is metadata only; actual permission enforcement uses the independent host/capability policy. Each definition resolves to a nominal package-qualified identity and declares targets (including outer versus inner), phase, retention, typed fields/defaults, repeatability and any explicit inheritance/merge behavior. Default: outer, nonrepeatable, no inheritance, compile retention, metadata-only. Arguments are bound exactly once in source order to fields; duplicate names, unknown keys, wrong types, excess/missing required arguments and inaccessible definitions reject. Constants, symbols, type descriptors and bounded immutable aggregate values are admitted where their phase permits; no live handles, mutable objects, I/O or implicit runtime calls. Contract expressions are a separate typed expression category evaluated against the annotated signature/state, not constant metadata values. Preserve nominal identities across imports; same spelling is not identity.

Retention:
- source: source tools and parsing, no compiled metadata;
- compile: typed compiler/processor visibility, erased from final artifact by default;
- binary: immutable versioned artifact metadata for offline consumers;
- runtime: explicitly registered immutable metadata available through bounded read-only introspection, including the compile and binary phases needed to emit it.

Retention is not authority. Do not expose private data, actor state, capabilities, arbitrary addresses, arbitrary invocation or dynamic generic instantiation. Runtime metadata is opt-in and reachability-preserved only for explicitly registered entries. No GC, JIT, classloader or runtime code generator required. Extend [AOT compile-time reflection](compile-time-reflection-ffi-layout-v1.md), preserving its closed-world restrictions; its FFI layout and ABI gates are unchanged. Mini: source/compile directives and proof contracts included; runtime metadata optional per explicit target feature, fail closed when absent; no mandatory reflective runtime.

## 3. Conditional compilation and directives

`cfg` and `cfg_attr` use a finite, typed build configuration supplied by the compiler: test, debug, release, declared features, target OS/arch/backend/profile, with Boolean composition and typed equality. Example: `#[cfg(target.os == #linux)]`, `#[cfg(feature: "networking")]`, `#[cfg_attr(debug, derive(Debug))]`. Unknown fields/features, ill-typed predicates and malformed directives reject; never treat an unknown predicate as false. Configuration may not read ambient environment, files or network. Test is an explicit build configuration, not a runtime condition. Excluded items remain lexically and syntactically valid but do not participate in name binding, type checking, expansion, dependency/reachability or executable emission; excluded code cannot cause a compile-time processor to run. Parse/validate the configuration controlling exclusion first. An inactive cfg_attr does not expand its payload; an active one is equivalent to the same direct attribute. Recursive expansion is bounded and deterministic. Multiple cfg attributes combine by conjunction.

`#[test]` registers a test only in a test build; `cfg(test)` controls presence, not test registration. Normal artifacts must not contain excluded symbols or test registrations. `inline` is an optimization request, not a semantic guarantee; layout directives must meet target-specific ABI checks. Lint directives compose with parent policy; inner settings cannot weaken protected ancestor/package restrictions, independent proof obligations or permissions. Unsupported effectful attributes fail closed (no silent ignore); unknown names reject in compiler mode, while source-only tools preserve them losslessly.

## 4. Processing and transformation

Phases: parse -> resolve/evaluate configuration -> resolve syntax-phase processors and expand -> type/name/ownership/effect analysis -> typed metadata queries and derive expansion -> recheck all generated declarations, including configuration -> discharge proof obligations -> closed-world specialization and reachability -> lowering/link/retention. Iterate expansion under explicit depth, step, time, memory and emitted-node budgets. Reject cycles and conflicting nonrepeatable attributes after normalization. Preserve origin spans, stable ordering and hygienic generated identifiers; explicit exported names obey ordinary collision/visibility checks. Processors are not a second runtime, and may not silently rewrite existing const/symbol rules. Typed derive consumes an immutable descriptor; generation may use private fields only within authorized declaring-module visibility. No unchecked generated AST/IR.

Custom processors and procedural attribute macros execute only during builds in a sandbox with independent least-privilege grants; default no filesystem/network/process/environment/clock access, deterministic inputs and bounded resources. External inputs if permitted are declared and content-addressed; caches bind source, compiler/plugin digests, configuration, grants and declared inputs. Generated code is checked under the same or stricter rules as handwritten code; macros cannot mint capabilities, suppress proof gates or bypass actor isolation. Runtime expansion is forbidden. Stable semantics must not depend on which backend runs the build.

## 5. Contracts and actors

```atto
@pure
@requires(x >= 0)
@ensures(result >= 0)
fnc square(int x) -> int { return x * x; }
```

The sample does not prove overflow freedom or totality. Contracts have typed, scoped, side-effect-free predicates. `result` is a postcondition-only binding. Separate preconditions, postconditions, invariants, termination, no_alloc/no_suspend, determinism, constant-time, deadlock freedom, memory bounds and WCET obligations with explicit models and target assumptions. Report PROVEN, RUNTIME_CHECKED, UNPROVEN, or UNSUPPORTED independently. Runtime checks are allowed only where the contract/profile explicitly permits and their failure follows the existing typed error policy; strict proof-required builds reject unproven/unsupported claims. Never equate testing or optimizer hints with proof. Proof receipts bind normalized IR, configuration, target, solver/model/version, assumptions and result. Unknown/timeout is not proven. Constant-time/WCET are target-specific, not source-only labels.

Actor annotations such as supervision, mailbox_capacity, message_concurrency, scheduling, priority and deadline are typed inputs to existing Theater/Director/Runtime policy and admission, not new schedulers or privilege grants. Validate target support, quotas and existing lifecycle/ownership/scheduling rules. No annotation authorizes bypassing sealed state, capability ceilings, priority CONTROL panic delivery or supervision. Unsupported guarantees reject instead of accepting decorative labels.

## 6. Verification and rollout

See [target cases](../conformance/unified-annotations-attributes-v1.json). Each lane must report real compiler admission, rejected diagnostic/no new artifact, normalized IR and formatter round trips; actual test/normal binary differential, runtime metadata and guest AOT, deterministic macro expansion and sandbox denials where applicable. Inspect link/symbol reachability; do not equate source acceptance with executable support. Include Java/GraalVM, LLVM, .NET, independent Wasm, Forge, Cranelift, Rust, JS, applicable HDL and embedded/Mini profiles. Unsupported capability is explicitly distinguished from passed and not executed. Host reference model is not a compiler proof.

Existing implementation work to reconcile before backend rollout: [Java build-only macro policy #568](https://github.com/atto-lang/atto-source.java/pull/568), [Java AOT admission #646](https://github.com/atto-lang/atto-source.java/pull/646), [Wasm annotation admission #153](https://github.com/atto-lang/atto-runtime.wasm/pull/153), [Rust Throws parsing #305](https://github.com/atto-lang/atto-source.rs/pull/305), [Java signature contracts #1061](https://github.com/atto-lang/atto-source.java/pull/1061). These are discovery candidates, not a completed diff-level overlap disposition. Do not create competing backend implementations without inspecting them.

No parser, formatter, backend, runtime reflection, formal proof or guest certification is claimed by this target. Zero-step CI is NOT_EXECUTED. Record exact source/toolchain/target/configuration and real executed steps for subsequent claims.

## 7. Admission migration and finite policy model (2026-12-15)

The existing annotation-admission v1 corpus is a phase-scoped baseline, not a replacement for this unified target. Preserve all unsupported-feature rejections until the real compiler implements and validates the new syntax. Opaque legacy metadata (e.g. Java BuildMetadata) may remain only within its explicitly versioned legacy profile and is never executable authority. Migrate to nominal typed registration; do not silently drop metadata or globally ban the owner-approved const sigil. Conditional inclusion is ancestor-monotone: an excluded parent cannot be resurrected by an included child; no macro from an excluded ancestor runs. Unsupported or unknown configuration values fail closed. For an active declaration the parser, generated-code recheck, proof policy, and capability policy remain separate obligations. Runtime registration is necessary for runtime metadata, not sufficient for reflective invocation or private access.

Overlap audit (selected patch review): Java #646 includes the #568 bounded expression macro implementation, adds group-depth and forbidden-template checks, and hardens FromJson target admission; treat #646 as the integration candidate and retain unique #568 coverage after complete diff and exact-head tests. Java #1061 changes AnnotationExpander reconstruction to preserve staticContracts; it is a stacked static signature contract, not a general requires/ensures verifier. Keep that field through future generated-AST transformations. Wasm #153 provides an immutable-source preflight lexer and existing 17-vector contract: it is not a parser, rejects template interpolation conservatively, and must be reconciled with both bracket sigils and valid @ const declarations before rollout. Rust #305 is a stacked failure-effect parser/reachability change; retain its explicit annotation context and distinguish empty effect bounds from omitted bounds. No closure/supersession or merge eligibility claimed.

[Finite admission-policy model](../verification/unified_annotation_admission.mjs): execute with node verification/unified_annotation_admission.mjs. Exhaustive over 13824 Boolean/finite configurations, 7 deliberate faulty admission variants detected. This is a bounded host reference check of exclusion, authority, generated-code recheck, strict proof gate and runtime retention; it does not prove a real parser, compiler, capability sandbox, solver or backend implementation. Runtime checkable vs proof-required behavior and phase separation remain subject to real guest evidence. All 55 source scenarios remain NOT_EXECUTED.
