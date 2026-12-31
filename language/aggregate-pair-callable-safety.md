# Recursive aggregates, Pair labels and callable arity — verification note

Status: mathematical model and executed bounded/SMT checks, not a verified compiler. The Fnc<R,P> generic encoding (P is the parameter tuple) remains a proposed type-surface contract pending reconciliation with legacy Fnc spellings. No new ownership/ABI claims.

## Owner-requested formatter rule (2026-11-28)

In separate scopes these four declarations denote the same nominal Pair<int> with static key "v" and payload 5:

```atto
const v := 5;
const v = v := 5;
const v = "v" := 5;
const v = Pair.of("v", 5);
```

Canonical atto-format output for the second spelling is the third. A bare identifier on the key side of := is lexical text, not a variable read. Quote the repeated identifier only after recognizing the inferred declaration and its Pair initializer; do not quote an ordinary named argument, Record field, or a value operand. Preserve the RHS, source order, initializer scope, decoded key, const eligibility, and nominal type. In particular const v = v := v; still needs an accessible outer value v; formatting must not introduce an early binding. Leave name-derived binding sugar and already quoted keys intact. Initial formatter implementation is conservative: visible single-line prefix, plain ASCII identifier, no intervening comments; other spellings are not certified rewritten. The source language permits other valid identifier/key spellings under its existing rules.

```atto
fnc consume(Pair<int> x, int y): int {
    return x.value + y;
}
consume(x = v := 5, y = 37); // named arguments; first operand is whole Pair
consume(v := 5, 37);         // two positional arguments, first is Pair
consume(x = "v" := 5, y: 37);
```

The key "v" is not a formal parameter name. A Pair is not implicitly unwrapped. A Tuple of Pairs preserves its ordered slots, including duplicate lexical keys; a Record requires unique field names. The existing inline Pair-to-Record field constructor rule remains local to that explicit Record production. It does not change ordinary positional Pair expressions into named call arguments. General Pair-valued parameter passing is a language target, not implemented by the tested JS scalar profiles.

## Proposed callable encoding and recursive products

In Fnc<R,P>, R is the arbitrary result type and P is the ordered parameter-type tuple. Under this proposal Fnc<int,(int)> has one int parameter; Fnc<(|int|),(int)> returns a singleton Tuple. Fnc<int,(int,bool)> has two parameters, whereas Fnc<int,(| (|int,bool|) |)> has one tuple parameter. Fnc<Unit,()> has zero parameters; Fnc<Unit,(Unit)> has one Unit parameter. The dot-prefix type alias .(int) is a proposed extension to type syntax, not a tested implementation. Resolve compatibility with existing Fnc<int,int> and grouped parameter-type forms explicitly before adoption. Non-first-class routine authority is not granted by an equal scalar signature.

## SMT counterexample checks

Run `z3 conformance/aggregate-pair-callable-model.smt2`. Exact model Git blob c3d158c02969af0e4d80586c19fb4ada7cee4ed5; SHA-256 d80be65f724b106d2cc6c6cd36812591c7f2a9e8c79efb1cccac959fac9433c2. Executed using the installed Z3 shared library and SMT-LIB interface: all 14 queries returned unsat. This is unbounded quantifier-free algebraic reasoning over recursive datatype terms, not bounded enumeration of type depths. Checks cover disjoint kinds and zero-sized values, contextual empty classification, nested type constructor injectivity, nominal Pair separation, scalar vs tuple result, function arity, return/parameter injectivity, four Pair spellings, rewrite key/value/evaluation-count invariance, local separator role discrimination and two-slot named binding.

The model abstracts Record field names as a canonical list of types; it does not prove field-name layout, subtyping, parser refinement or arbitrary evaluation order. Pair evaluation is represented by an explicit increment, not derived from an actual compiler execution trace. The separator function distinguishes local roles and does not model Record-specific inline Pair conversion. The named-slot theorem assumes a valid resolved two-slot permutation; it does not prove full call resolution, defaults, spread, borrow checking, error effects or lexical analysis. The callable algebra is conditional on the proposed generic encoding. Arrays are modeled as recursive type constructors, not physical memory. The separate [nested Record checker](nested-record-fragment-safety.md) tests bounded grammar ambiguity and contextual shape; full grammar and ownership theorems remain open.

## Executed compiler and formatter evidence

- JS #292 exact head 18f59e1f35eab3e5470ce1adc90df377ea97bee5: 44/44 focused adapted V8 groups, 703 equality and 1,067 rejection assertions. The four same-name Pair forms yield the same scalar IR and typed Pair<int> alias .value=5; missing RHS binding, implicit scalar/Record conversion, duplicate binding and slot mutation reject. This does not observe string .key at runtime or an escaping Pair representation. The 128 mixed four-layer Record/Tuple executions remain green.
- JS program-v2 named-argument suites on a0dce75410537f8db4e7d81fadf451029b30add4: 9/9 groups, 25 equality/deep equality and 24 rejection assertions. Colon/equal calls, lexical evaluation ordering, permutations and malformed plans checked. Pair arguments correctly fenced as unsupported by that profile, not a language prohibition. Adapted V8 execution, not full Node CI.
- Formatter #109 exact head 3933e24331a1fc795bd26cb9220a714340d48836: source-owned run 46190948355 completed successfully with exact candidate verification, focused Pair regression and full formatter library regression. Recursive product integration run 46190948325 also passed. Narrow rewrite and idempotence tests were included in the library. No full compiler refinement theorem; PR remains draft.

## Recursive Array/Pair and native follow-up (2026-11-28)

[Second SMT model](../conformance/recursive-product-refinement.smt2), exact Git blob 5b852915ffc89a021dca7800a9e03ee0f16fb3cb, SHA-256 c28a3ea33abc1b07fcb7049bea9b18c7b18877cf2dc286fb534f2ea5d3e9f7a6: executed through the local Z3 SMT-LIB interface; 16/16 counterexample queries UNSAT and 2/2 positive consistency controls SAT. These are algebraic obligations for recursive constructors, exact homogeneous Array element type, zero-slot separation, independently resolved contextual empty classification, index bounds, disjoint typed slot writes, commutation of independent slot placement, distinct Record labels and callable input/output type identity. Slot placement is modeled after evaluation; no claim that arbitrary effects commute. The Record map theorem assumes distinct names; no claim that duplicate input syntax is accepted. The model does not establish runtime allocation, GC, ownership, parser completeness or general overload resolution.

JS #292 exact head adf535f6cd77660f3f48d72ceda1cb88a5820d87, compiler blob f5d6e17db17723fcd18497e7fce83b0fe7f85267, test blob 2bfc4cbc7621bbaa0030f4dddf5b3cd1eee26a75: 45/45 focused adapted V8 groups, 721 equality and 1,083 rejection assertions. Closed constexpr Array-of-product and recursive Pair payload witnesses execute scalar projections; homogeneous exact element types and resolved nested context checked. This is not an escaping or dynamic Array/Pair ABI. Sibling-derived speculative empty classification is rejected in this profile; general sibling inference, implicit coercion and contextual array element inference remain decision probes. Unsupported-feature and semantic errors are not interchangeable. Whole Pair named arguments remain gated.

LLVM #1127 exact candidate 126765beb38fc29be90936f50c66e1daf338a26d, Parser.cpp blob f8c32484905992c3bdefe90922a7aae7a75c6de1, native test blob e87a2cce2130856e627d8f2943a9627077954b99: recursive closed Record/Tuple metadata, nested empty-type expectation, chained integer projections and explicit Unit declaration candidate; 172 positive targets (344 intended O0/O2 guests), 52 negatives, including generated 128 alternating products. NOT_EXECUTED; no native build or guest receipt. Array and Pair recursive native lowering remains unsupported in this candidate. Source allowlists deny unapproved external copies.

Older Product draft #323 now carries an explicit supersession note (786deee9108f6aead513eb85ae765f9eddfc94b2) for default Unit and Map, preserving unresolved Product trait/generic choices. Do not run historical default-Tuple probes as required new-profile expectations without reconciliation. The exact owner-approved syntax, not a conflicting old candidate or inferred feature policy, defines portable targets.

## Named binding refinement and Rust dot-product follow-up

[Named-binding SMT model](../conformance/named-binding-refinement.smt2) (exact Git blob f3e560273e94fcc4cb0d2219a6a83e492d93309a, SHA-256 d786c69e7983e79f8249ef75569ecef72388a39fe4c15d4f05d046f2f28867d1) was executed with the local Z3 shared library: ten counterexample queries UNSAT and three SAT controls. Inverse witnesses establish injectivity and selected-slot coverage under the stated hypotheses; placement preserves already evaluated values. This does not prove that the compiler computes such witnesses, that every arbitrary plan is a bijection without the hypotheses, or that arbitrary effects can be reordered. The first-fault model proves associativity but NOT commutativity; distinct faults expose the difference between source-order and formal-order evaluation. The SAT controls show why bounds alone are insufficient, that a nonidentity plan is possible, and that reordering faulting operands can change the observed result.

JS #292 at 3465875c57be96120c42ee8231b8b9e3bc0ea308, named-argument test blob 2e213acbc5adbbadc10e96f7d29501aa342964c4: 11/11 adapted V8 groups, 635 equality/deep-equality and 422 rejection assertions. The new generated matrix covers 204 executions (199 named plans, five all-positional controls) for every suffix permutation after every possible positional prefix through arity five, plus 397 malformed IR plans. These are real scalar guest evaluations via the adapted harness, not full Node ESM CI, a general callable ABI, or Pair-valued call support. [Portable target generator](../conformance/named-binding-refinement-v1.mjs) independently generates 204 guest targets and six source rejection targets; inventory and permutations checked. Exact generator blob 50c5ced0e24040a15d656528c5fc6a2359cc3c67 was additionally run against JS head 3465875c57be96120c42ee8231b8b9e3bc0ea308: all 204 portable exit-code witnesses executed with result 0 and all six malformed source cases rejected with binding/arity diagnostics in the adapted V8 harness. The portable corpus remains NOT_EXECUTED for all other backends; no native Node CI claim.

Rust #766 at 983e16dd98bed4ddff9bbab350cf4482e1d204ec, parser blob e01fdc9106c54e3656f3319756436e3afdba7290 and test blob 5f31591d9f18e43eb49ffa6b796b75cd59447c6a: adds contiguous prefix dot Record/Tuple AST admission and tests for type identity, nested AST shape, explicit kind and delimiter boundaries. Rust native compile/guest NOT_EXECUTED; branch conflict remains. No Unit/default-Map, explicit bar syntax, quoted static label, runtime recursive allocation or full parity claim. Legacy ordinary empty Tuple behavior remains on that branch pending separate AST/type changes.

All material source CI and private transfer requirements remain independent of these model checks.


## Aggregate builder inductive verification (2026-11-28)

The independent [aggregate-builder-invariants.smt2](../conformance/aggregate-builder-invariants.smt2) model was executed with Z3 via its SMT-LIB interface. Exact Git blob `1ae7a27c6a9add1022046cc8a46633c06bcd6091`; SHA-256 `b21348ac8acf7f0c4a344a0b5c429bb01e5733e52c53d26724c14064af82067b`. All 14 counterexample queries returned UNSAT; four weakening/non-vacuity controls returned SAT.

For array construction, the invariant at an arbitrary index k is that initialization is equivalent to 0 <= k < initialized length, and initialized slots have the resolved element type. The empty base case and pointwise append step are checked symbolically over unbounded mathematical integers and recursive type terms; this establishes the modeled prefix invariant by induction. A denied type-mismatched append is state-neutral. Earlier complete values retain their identity. Finalization requires the entire requested prefix.

For closed Record construction, an insertion is admitted only for a required, currently absent field of the exact expected type. Pointwise field invariance and noninterference are checked; duplicate or unknown fields cannot modify data/presence. Final presence must equal the required field set, including Unit-valued fields. Routine and first-class callable tags remain distinct even when return/parameter signatures coincide. These are abstract builder transitions: no compiler refinement, memory allocation, machine-integer overflow, effects, cleanup, ownership, parser or ABI proof is implied. The SAT controls exercise a valid nested-product append and witnesses to weakening the type, duplicate or presence guards.

Cross-backend execution boundary: .NET #392 now has a bounded local metadata candidate for Unit, empty Map, explicit empty Records/Tuples, and contiguous dot aggregate aliases; CoreCLR and NativeAOT NOT_EXECUTED on the new head. General nested products, nonempty bar forms and Unit slots remain separately gated there. JS #292 exact head `5be3f1334c401cc16c5ed6b2eff7f9a092933c9e` independently re-executed 47/47 focused groups (725 equality and 1,091 rejection assertions) including the recently added closed constexpr arrays, nested Pair values and bounded Map cardinality. Adapted V8 harness, not whole-tree Node CI or escaping aggregate runtime proof.
