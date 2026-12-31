# Pattern enum members and exhaustive matching — proposed v1 (2026-12-03)

Extends #349 and #469; ordinary enum/ADT constructors and ordinary versus explicit ordered match remain unchanged. Candidate contract, not current compiler support.

```atto
define enum Sign as
    Negative -> on < 0
    Zero -> on 0
    Positive -> on > 0
end

return match<string> number over
    Sign.Negative -> "negative",
    Sign.Zero -> "zero",
    Sign.Positive -> "positive"
end
```

A pattern enum is a namespace of named typed predicates, not a new nominal value type or discriminant. All members have pattern RHS in the first slice; mixed declarations are deferred. Existing enum/ADT constructors remain contextual patterns, not implicitly converted enum values. Bare qualified pattern members use #469 resolution; no redundant on wrapper or unknown-name wildcard.

```atto
define enum IntPattern as
    Exactly(int x) -> on x
    Between(int lo, int hi) -> on lo..hi
    Anything -> on _
end
```

Relational and inclusive range spelling is proposed here. Reversed constant ranges are empty. Parameters are immutable typed inputs, not output binders; on x means equality against the supplied argument. Hygienic lexical substitution, no name capture. First executable slice: closed compile-time exact signed scalar literals, inequalities, ranges, wildcard and named references. Dynamic arguments/effects deferred. Stored Pattern values cannot inject lexical binders; existing contextual ADT binders remain intact. Some(x) -> on x denotes parameterized equality; None -> on _ matches everything, not actual Option.None. Wrong arity/type, unresolved names, unsupported effects, recursive aliases including indirect cycles reject. Memoize expansion by resolved identity, typed arguments and domain; deterministic budgets, exhaustion is unknown not proven. Wildcard may specialize to admitted domains. Preserve existing type identity/equality; cross-numeric semantics unchanged.

## Coverage
For actual subject domain D, union of successful arm sets must equal D. Merely listing every named member proves nothing. Ordinary nonfallback arms need provably disjoint predicates; explicit match first preserves source priority but must still be exhaustive and reject proven dead arms. Only the existing final unguarded syntactic wildcard is exempt from ordinary overlap; a named wildcard is not implicitly granted the exception in v1. A fallback cannot be provably dead. A guard narrows success; unknown guards/descriptors do not contribute definite coverage. Use #469 lower/upper bounds: lower union covers D to prove completeness; disjoint upper bounds prove disjointness; current upper contained in previous lower proves deadness. Upper overlap alone is unknown, not proof of actual overlap. Provide typed counterexamples for proven gaps/overlaps (omitting Sign.Zero yields 0); resource limits or undecidable predicates remain unknown. No hidden priority switch. Open-world interfaces, floats including NaN, structural cases and opaque predicates need domain-specific proof or appropriate fallback.

For fixed-width signed integer domains normalize closed predicates to sorted disjoint inclusive intervals, clip to domain, merge adjacent intervals with widened arithmetic (no overflow at maximum), compute union/intersection/difference; complement relative to actual domain. For ADTs recurse into payload coverage after nominal family/tag validation; partial payload coverage is not whole tag coverage. For sealed types only authenticated closed subtype sets may establish coverage. Reuse typed Pattern IR, subject-once evaluation and guard/loan rollback. Static patterns erase into comparisons; no hidden allocation, boxing, runtime parsing, JIT, implicit actor transfer, or ABI changes.

## Qualification
Required guest cases (all NOT_EXECUTED): complete sign; omitted zero; partial namespace; alias overlap; boundary min/max; typed parameter substitution and wrong arity; nested references and cycles; incompatible types; explicit ordered overlap with reachable wildcard; dead wildcard; unknown guard and descriptor; existing Some/None; formatter roundtrip; closed descriptor storage; no-allocation and strict AOT receipts independently. Java, Rust, LLVM, Forge, JS, Wasm, .NET, Cranelift, Atto and supported HDL/realtime profiles require independent parser, checker, lowering, emitted guest and negative/no-artifact evidence. Reject unsupported profiles rather than silently miscompile.

The host model uses the complete signed 4-bit domain and independently compares interval expansion and admission bounds against pointwise evaluation: {"membership":544,"cases":13882,"unknownCoverageControls":1731,"nameDisjointControls":2564,"dropZeroControls":78,"deadFallbackControls":5}. Controls are counts of distinguishing witnesses for weakened rules (unknown coverage, name-based disjointness, dropping zero, dead fallback); not actual compiler mutations. Alias cycle rejection tested. The model does not test parser, typed substitution, arbitrary-width arithmetic, actual dynamic predicates, ADT refinement, allocation, guest behavior or backend parity. Hosted replay separately required.

## Full-width interval proof (host model)

The exact SMT blob c35412862a87d969a1d5c58f2e46d6956b703220 in tests/pattern-enum-i64.smt2 was executed using libz3 4.13.3.0: six UNSAT obligations and three SAT controls. For arbitrary signed i64 endpoints and subjects, prove trichotomy coverage, the sorted touching-interval union equivalence, representable gap witness, both directions of overlap admission, and the widened successor at MAX. The 65-bit sign-extended intermediate avoids the native-width wraparound witnessed by a negative control. Other controls witness missing zero and semantic overlap of differently named members. Each proof assumes valid ordered intervals where stated; does not prove interval parsing, arbitrary list normalization, all numeric coercions, guard semantics, alias substitution, concrete compiler refinement or guest execution. Host CI now replays the exact sequence and rejects missing/unknown/extra solver outcomes.

## Predicate composition and nested Option coverage (abstract host proof)

Exact blob 6e36baf5ac7a95efa8efd4461548c4caa34cab2c, tests/pattern-enum-composition.smt2, executed locally with libz3 4.13.3.0: seven UNSAT obligations and three SAT controls. Intersection of signed i64 ranges is the interval from max lower endpoint to min upper endpoint, including empty reversed intervals; Exactly(k) denotes a singleton interval; complement partitions a fixed valid subject domain; nested Option<Option<i64>> splits into outer None, Some(None), and Some(Some(payload)) classified by sign; matching the innermost payload requires both tags. Guards narrow successful sets. Negative controls exhibit false guards, omitted nested zero, and a missing outer tag. These are abstract predicate identities under valid typed subject premises, not a proof of parser hygiene, canonical family validation, physical payload projection, arbitrary ADT recursion, emitted code, or actual compiler behavior. The CI workflow checks the exact outcome sequence. Preserve unknown versus proven-gap distinction.

## Backward-only alias implementation profile

The initial JS parser candidate (atto-source.js#478) supports closed signed-i64 equality members, backward closed alias references and one typed integer parameter instantiated with a literal; forward aliases, parameterized alias edges, wildcard/range members and dynamic arguments reject in this narrower profile. General acyclic forward reference support is not forbidden by the language contract; it is deferred. Backward references provide a natural declaration-order rank, and fuel >= rank is preserved under one strict decreasing step, proving termination of any path in the abstract rank model. Exact blob af122d2a64b52569a8d1cc91069cbf63ff2f089d executed locally with Z3 4.13.3.0: five UNSAT queries and two SAT controls. The equality identity query assumes resolved argument identity; the outer-name counterexample illustrates why resolution matters. Neither proves actual parser hygiene or arbitrary parameter substitution. The exact JS candidate d749a4ec18482d33c8462dc416e236d74aa4492d executed the committed test body with 14 source dependency blobs in an adapted V8 harness: nine generated guests and 22 compiler-negative cases passed, 40 assertions. Not a Node CI receipt or evidence for any other backend.
