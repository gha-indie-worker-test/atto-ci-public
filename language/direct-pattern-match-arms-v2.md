# Direct first-class Pattern match arms — candidate v2 (2026-12-03)

Follow-up to merged #349 (first-class Pattern values), #350 (compile-time membership), and #301 (guards and aliases). Consolidated into #469 alongside the [canonical v1 Pattern chapter](first-class-pattern-values-v1.md). Source request: https://chatgpt.com/share/6b11c25b-9e7c-83ea-b157-2d88a689d75e . This amendment is a proposed semantic contract, not current compiler support.

## Requested surface

```atto
const Pattern[] patterns = [on "foo", is int, implements Foo];

match<int> x over
    on "hi" -> 0,
    patterns[0] -> 1,
    patterns[1] -> 2,
    patterns[2] -> 3,
    Some(v) -> 4,
    None -> 5,
    _ -> -1
end
```

The example assumes a subject domain admitting these patterns, a declared interface Foo, and compatible arm results. Its literal `Some(v) -> 4` deliberately does not use v.

## Ordering resolution (2026-12-03)

Preserve the existing ordinary-match disjointness rule, including Java's merged [#1529](https://github.com/atto-lang/atto-source.java/pull/1529) and spec #301/#349. Bare descriptor syntax changes how an arm obtains its pattern, not the dispatch mode. Ordinary `match<T> x over` admits the exact requested example if the compiler proves pairwise non-overlap of all reachable non-fallback arms under the actual subject domain; the final unguarded wildcard is exempt from pairwise overlap but must not be dead. In particular a const array and literal index permit expansion only if the initializer, index, resolved identity, immutable storage, and alias/lifetime facts establish the same descriptor at use. Const spelling alone does not prove deep immutability. Interface and nominal type combinations require sound disjointness evidence; an open domain or unknown interface relationship is not evidence. Do not assume that an interface cannot be implemented by a scalar or constructor type merely because the host implementation happens not to support it.

If the proof is unknown or overlapping, the programmer can explicitly select ordered mode using the already-tested Java spelling `match<int> first x over` (untyped: `match first x over`). This is the fallback for the exact example if its declared domain is open or its descriptors are runtime values; no implicit mode switch merely because a bare descriptor is present. In ordered mode preserve source priority, reject proven dead arms, and require exhaustive coverage separately. Opaque descriptors and unknown guards cannot prove coverage; a terminal wildcard covers the remaining values. The compiler must not execute descriptor expressions during proof, erase effects or suppress bounds/failure checks. A known malformed or out-of-range constant index is diagnosed under existing rules; a reached runtime bounds failure is not mismatch.

```atto
match<int> first x over
    on "hi" -> 0,
    patterns[0] -> 1,
    patterns[1] -> 2,
    patterns[2] -> 3,
    Some(v) -> 4,
    None -> 5,
    _ -> -1
end
```

Do not weaken ordinary-match proofs, existing specialization policies or legacy exclusive syntax. Preserve both the exact requested ordinary form under proven-disjoint conditions and the explicit ordered form as separate guest acceptance cases. This is an engineering decision to retain current compatibility, not a claim that the language owner separately ratified the policy or that these forms compile today.

## Contextual grammar and resolution

* `on expression` constructs a value-equality pattern. A bare literal/value expression is not an implicit equality pattern. Inline `is T`, `implements I`, constructor patterns, wildcard and existing structural pattern productions are distinct AST kinds.
* At top-level arm position a bare name, indexed access, or other admitted expression denotes a stored descriptor only if its static type resolves to the canonical Pattern abstraction. Do not reinterpret a bare unknown name as a catch-all binder, implicit value comparison or type test. Nested constructor binders remain lexical syntax; explicit subject alias productions are unchanged. Initially admit names and indexed access; calls/projections are later gated by ordinary effects, ownership and evaluation rules.
* Bare Some(v), None, Ok(v), Err(e) use resolved nominal constructor identity and arity in pattern context, not invocation or an Option/Result value. Some() and Some(_) discard without payload projection; None() remains invalid under the existing zero-payload constructor grammar. Preserve established constructor spellings and legacy prefixed forms during migration. A collision between a constructor and a descriptor name must be resolved by explicit qualification or diagnosed, not runtime guessing.
* In a contextual Pattern construction, Some(_), None and nested closed constructor patterns are candidates for genuine immutable descriptors; outside that context Some(42) and None remain ordinary Option values. Some(on 42) is an explicit literal subpattern. A stored descriptor cannot introduce lexical binders in a future arm; reject unbound captures in a descriptor or require a separate typed extraction API (not part of this slice). No implicit conversion Option/Result to Pattern.
* For the new surface, `on p` where p resolves to Pattern is redundant/invalid as descriptor application, with a positioned diagnostic recommending p alone. Preserve existing admitted legacy `on Some(...)`, `on None` and `on _` semantics; a compatibility warning and formatter migration are separate decisions, not blanket token removal. Explicit on ordinary value variables remains equality matching where existing resolution admits it; preserve legacy `on n` lexical binder semantics in grammar positions where already admitted. No implicit conversion from a binding to an equality test. Keep ordinary `in` semantics unchanged; no implicit pattern-list membership or general matches API is introduced.

## Typed lowering and dispatch

Lower to distinct inline pattern nodes, typed stored-descriptor applications, constructor patterns, and lexical binders. Evaluate subject once. In ordered match, reach arms in source order, evaluate each reached descriptor expression once (including checked array index once), evaluate its matcher once, evaluate a guard only on success and at most once, execute only selected arm; later arms remain unevaluated. Index/type/lifetime failures follow ordinary checked failure semantics, not mismatch. A dynamic descriptor has no implicit captures or arm body; an explicit alias may borrow the subject under #301. Failed guard or mismatch does not publish partial bindings or commit moves. Preserve cleanup, nonlocal exits, effect checks and suspension restrictions. Unknown descriptors/guards cannot establish coverage or disjointness; require fallback and existing ordered form where proof is unavailable. Never treat an empty array or descriptor as wildcard.

Use canonical type/interface/constructor identity, existing equality domains, and immutable descriptors; no reflection, runtime parsing, arbitrary user matcher execution or host eval. Closed compile-time descriptors lower to direct tests and may live in immutable static or inline storage. Dynamic arrays follow #349's allocator, checked bounds, ownership and lifetime obligations. No hidden tracing, mandatory JIT, implicit boxing or actor transfer. Allocation-free dispatch and strict AOT must be demonstrated on actual backends, not inferred from the host model.

## Independent guest acceptance matrix (all NOT_EXECUTED)

| Case | Requirement |
| --- | --- |
| stored-index | Exact mixed declaration; constant indexed arms distinguish "foo", other string, int and implementing nominal type |
| stored-name | Pattern parameter and local alias apply directly; bare scalar variable rejected |
| inline | on "hi", is int, implements Foo, wildcard retain distinct semantics |
| option | Some(v), None; returned v has payload type and scope only in matching arm |
| result | Ok(Some(v)), Ok(None), Err(e); nested nominal tags and exhaustiveness |
| contextual | Option construction distinct from closed Some(_)/None Pattern construction; reject stored Some(v) capture |
| overlap | exact requested over form with proven disjoint domains; opaque/overlapping descriptors rejected in ordinary match; typed `match<int> first` and untyped `match first` preserve source priority |
| evaluation | subject once; reached index/descriptor once; unvisited descriptors/guards never execute; false guard falls through |
| failures | out-of-bounds index is checked failure, not wildcard or fallthrough; unknown interface/constructor/arity and Pattern domain mismatch rejected |
| compatibility | legacy on constructor and on _ round trip unchanged; redundant on stored descriptor diagnosed; on scalar variable remains equality |
| coverage | opaque descriptor-only match rejected; fallback accepted with ordered form; nested Option coverage and partial payload counterexample |
| ownership | mismatch/false guard cannot consume subject or leak binders/loans; reject stale loans and implicit actor transfer |
| formatter | preserve distinction among bare descriptor, constructor, literal on, legacy prefixes, guards, annotations, nested expressions and arm separators |
| parity | execute same fixtures in Java, Rust, LLVM, Forge, JS, Wasm, .NET, Cranelift; pin compiler/source/tree/toolchain, show actual guest output or positioned negative and no artifact; strict AOT and allocation measurements separately |

Host model tests cover only finite, already validated, scalar/tagged constructors and ordered selection; no parser, interface subtyping, actual numeric equality widening, compiler refinement, ownership, guest, or formal proof is implied. Integrate with conformance #750/#751 and compiler tracking issues rather than duplicate those workstreams.


## Abstract admission proof (complementary to spec #469)

This combined candidate incorporates #469's v1 amendment and dispatch transition model and #470's admission oracle and SMT model. The v1 and v2 chapters use `match<int> first x over`, established by Java #1529. The admission and dispatch models are complementary; #470 should not be landed separately once this candidate is verified.

For an already validated, effect-free or appropriately modeled stable subject and environment, abstract each arm's success predicate A using lower and upper approximations L and U with L implies A implies U, pointwise. The empty prefix has all predicates false. Prefix union preserves the invariant by induction for arbitrary finite arm counts. If the upper approximations are disjoint, their actual successes cannot overlap. If the union of lower approximations covers the domain, actual coverage follows. If a current arm's upper approximation is contained in prior lower coverage, it is dead; a definite witness outside prior upper coverage proves reachability. Combine pattern and guard approximations by conjunction, never treating an unknown guard as definitely true. The terminal wildcard exemption concerns overlap only; it does not permit a provably dead fallback.

Executed locally with Z3 4.13.3.0, exact Git blob `5acf9da04092e7e05457b56127c1bd3ba2634651`: 7 UNSAT counterexample queries (base, inductive union, disjointness, coverage, deadness, live witness, guard composition), 4 SAT weakened-gate witnesses. This is a pointwise propositional induction on predicate bounds, not a proof that a production checker constructs sound bounds. It excludes failure/effect ordering, changing descriptor environments, dynamic index errors, cross-arm state mutation, type/subtyping theory, numeric coercion, allocation and ownership; those need separate refinement. Never infer a concrete overlap merely from overlapping upper bounds. Unknown results remain conservative diagnostics, not false claims of deadness or completeness. Preserve existing specialization and guard diagnostics.


## Candidate MIR lowering and binder rollback refinement

The new tests/direct-pattern-lowering-refinement.smt2 compares a prioritized abstract source relation with explicit guarded-block lowering over outcome, ordered events and live binder state. Nine UNSAT obligations and six SAT weakened-gate witnesses were executed locally with libz3 4.13.3.0. The independent Node differential reference checks 384 single-arm and 147,456 ordered two-arm combinations plus empty match; all six implemented CFG mutants are detected. The continuing path has no surviving binder loan, so trace-equivalent abstract arm transitions compose under ordered scanning. Actual compiler IR, pointer provenance, allocator behavior, multiple nested loans, body unwind/suspension cleanup and concrete guest effects remain unproved. Abstract index/loan/guard failure outcomes are not new language exception types. Preserve the existing admission proof and its guard/deadness rules rather than introducing a competing coverage policy. Wire the tests into the existing direct-pattern reference workflow. All guest cells remain NOT_EXECUTED until independently qualified.


## Static indexed descriptor preservation

Rust/Wasm candidate [atto-source.rs#1078](https://github.com/atto-lang/atto-source.rs/pull/1078) retains ordered descriptors alongside its pre-existing flattened membership union. An index selects a descriptor, not a scalar flattened alternative. A nested membership descriptor remains one source element. The SMT model tests/static-pattern-index.smt2 (Git blob dcaa15a32537a30cbea21a25b010e2e7f069ab9c) ran locally with Z3 4.13.3.0: five UNSAT obligations and three SAT witnesses. Append preserves prior slots and the new identity, and pointwise union reduction preserves membership; a validated in-range index selects the same descriptor predicate. Permutations, inclusive upper bounds and flattened nested groups demonstrate why the weaker representations are insufficient. This proves abstract table construction for a finite bounded profile, not concrete parser implementation, deep ownership, or the runtime array ABI. The 64-element bound belongs to the candidate implementation, not the language contract. Source adapters and actual guests remain independently gated.


## Linear ADT dispatch selection flag and lazy payload projection

The recovered Rust/Wasm candidate in #1078 reuses the earlier #246/#259 design: each candidate is reached only when no prior arm has been selected; a matching tag gates its optional named payload projection; a successful guard marks selection before the body; a non-returning statement arm suppresses every later arm. The new tests/adt-selection-flag.smt2 (Git blob bd91d53a5ebc95a24ead96debb38e3f6899058e4) executed with Z3 4.13.3.0 and returned seven UNSAT safety/induction obligations and three SAT weakened-rule witnesses. This is an abstract atomic-step proof with ghost selection count initialized to zero, not a proof of the compiler, payload ABI, ownership cleanup, user guard termination or arbitrary effects. Typed-IR structural tests and real guest execution are separate gates. Preserve the existing ordinary-match proof rules and compatibility policy; recovering guarded variant semantics does not certify general exclusive-match admission.


## Exact-width scalar descriptor lowering

The restricted Rust/Wasm #1078 and JS #463 candidates retain ordered compile-time descriptors. In the closed scalar i64 fragment, the new tests/static-pattern-i64-refinement.smt2 (Git blob 5ded22124f0dad39ca45d2d6b4d73b74ea5e736f) compares logical predicates with a nested branch form over arbitrary 64-bit words. Local Z3 4.13.3.0 returned five UNSAT obligations and four SAT weakened-gate witnesses, including loss of element identity from flattening, i32 truncation, missing type-kind admission and missing selection gate. Abstract model only: it assumes a validated kind and exact scalar equality; it does not model floating-point, string or interface identity, integer conversion, actual emitted Wasm/JS or general compiler refinement. Run generated guests separately, including wide signed inputs. The restricted typed return-match implementation must retain non-converting result ascription; arbitrary expression positions and braced typed arms are separately gated.


## Lexical capture admission

The abstract `tests/adt-capture-admission.smt2` models capture freshness, valid family/tag, bounded slot identity, discard and scope exit. Six safety obligations and three weakened-rule witnesses are required by CI. This models lexical capture authority only, not runtime payload validation, loan release, or production compiler correctness. JavaScript #463 validates no-capture discard and forged IR separately; LLVM #1369 targets static indexed descriptors.


## Indexed Ref32 descriptor admission (abstract candidate)

Builds on the merged platform-conformance #956 spatial-bound contract. The model `tests/pattern-ref32-indexed-access.smt2` uses an illustrative 16-byte aligned descriptor stride, 37-bit intermediate byte arithmetic, an unsigned 32-bit address and 33-bit capacity. Admission requires a live matching generation, authenticated arena domain and pin as independent premises. Five safety queries and three weakened controls are gated; this is neither an ABI choice nor a proof of generation non-reuse, allocator implementation, physical reclamation or production compiler correctness. The existing static scalar LLVM #1369 candidate erases its descriptors; this heap model instead targets future runtime descriptors.


## Closed Option descriptor refinement

The abstract bounded model `tests/closed-option-refinement.smt2` compares a logical source predicate to a branch-shaped lowering for five closed depth-two Option descriptors. Five UNSAT obligations and three SAT weakened-rule controls are gated. Nested identity is preserved, family/tag checks precede projection, and a discarded payload has no projection in this model. This is not a proof of concrete Java AST/guest lowering, arbitrary recursion, runtime payload validation, or loans. Java #2776 tests a restricted stored Option syntax independently.
