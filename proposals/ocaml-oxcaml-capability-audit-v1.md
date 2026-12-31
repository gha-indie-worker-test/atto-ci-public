# OCaml and OxCaml design review for AttoLang

[Tracking issue 903](https://github.com/atto-lang/atto-spec/issues/903) · Documentation proposal · Guest evidence NOT_EXECUTED

The four companion drafts explore mechanisms that fit Atto's existing goals. They grant no language syntax, change no adopted rule and make no backend support claim. The [evidence guide](ocaml-oxcaml-semantics-and-evidence-v1.md) separates the claims reviewers should evaluate.

| Review topic | Issue | Draft PR |
| --- | --- | --- |
| Constructor equations, hidden types, guarded coverage and moves | [#910](https://github.com/atto-lang/atto-spec/issues/910) | [#914](https://github.com/atto-lang/atto-spec/pull/914) |
| Escaping loans, actor transfers, allocation scope and ABI | [#911](https://github.com/atto-lang/atto-spec/issues/911) | [#915](https://github.com/atto-lang/atto-spec/pull/915) |
| Module identity, separate compilation, callback effects and cancellation | [#912](https://github.com/atto-lang/atto-spec/issues/912) | [#916](https://github.com/atto-lang/atto-spec/pull/916) |
| Stack bounds, incomplete construction and persistent updates | [#913](https://github.com/atto-lang/atto-spec/issues/913) | [#917](https://github.com/atto-lang/atto-spec/pull/917) |

## Where current contracts end

| Starting point | Question for review |
| --- | --- |
| [Nominal variants and generics](../spec/02-types-and-patterns.md) | Which constructor equations may refine an index, and where must inference stop? |
| [Scoped pattern aliases](../spec/27-typed-enum-pattern-aliases.md) | Which field obligations remain after a selected arm consumes part of a value? |
| [Inferred lifetimes](../spec/27-inferred-lifetimes.md) | Which backing regions can remain borrowed across suspension? |
| [Modules and AOT](../spec/09-modules-and-aot.md) | Do two applications of a static provider produce interchangeable abstract types? |
| [Effects and lifetimes](../spec/23-effects-and-lifetimes.md) | Who retires pending captures if a handler exits early? |
| [Persistent collections](../language/persistent-immutable-collections-v1.md) | Can reuse preserve all prior versions, including shared descendants? |

## Scope of review

Use the applicable edition and profile for each example. A draft chapter or parser accepting a spelling does not ratify it. Record any missing syntax separately for owner review. Keep examples in prose when no source form has been agreed.

[Java 280](https://github.com/atto-lang/atto-source.java/issues/280) covers related protocol types. [Conformance 172](https://github.com/atto-lang/atto-platform-conformance/issues/172) tracks real guest execution. [Formal verification 126](https://github.com/atto-lang/atto-formal-verification/issues/126) tracks separate proof obligations. These links identify related work only.

Future comparisons should report java, rs, llvm, cranelift, net, js, wasm, wasmtime and forge independently. Include single-threaded and multithreaded results for runtime behavior. No implementation or execution is requested by this review.
