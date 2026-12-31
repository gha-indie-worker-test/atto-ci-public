# Callable invocation intrinsics v1

See [scoped invocation and metadata](explicit-invocation-v1.md#scoped-invocation-and-metadata).
`f::call a, b` and `f::do a, b` take operands directly. Use an attached
postfix bang for zero arguments (`clock::call!`, `f::arity!`, `f::signature!`).
Only a complete immediate partial slot can use `::` as a hole in
`f::partial ::, b`. Preserve qualified names and ordinary dotted calls.
Use [explicit callable references](explicit-invocation-v1.md#explicit-callable-references)
such as `f::ref` and `obj.method::ref` to select without invoking.
Intrinsic operations have no callable identity. Reject `f::arity::ref` and
`f::compose::curry!`. A completed transformation yields a callable that
supports the same applicable operations as a declared function.

**Status: owner-directed TARGET; backend implementation and performance evidence NOT_EXECUTED.**

## Surface and resolution

For a statically resolved callable value `f` of signature `(A, B) => R`, the expressions `f(a, b)`, `f.call(a, b)` and `f.apply(tuple(a, b))` all invoke that callable and return the same declared result and effects. `f.call()` and `f.apply(tuple())` are the zero-arity equivalents when the empty tuple is supported. A one-element tuple is constructed with the established tuple constructor. These are compiler-provided operations on callable types, not methods stored in a function instance.

Resolve the base expression and its static type before recognizing these intrinsic names. Ordinary class/functor members called `call` or `apply` retain their normal member resolution; do not intercept them by name alone. A resolved method reference retains its receiver with the original lifetime and ownership constraints. Neither intrinsic accepts a special receiver parameter or rebinds self/this. Ordinary argument binding, receiver substitution and automatic partial application or currying remain prohibited. The distinct [callable metadata binding proposal](../proposals/callable-metadata-binding-v1.md) would permit `::bind(...)` / `::(...)` only on a statically resolved callable with a declared binding schema; no invocation formal is filled or removed. Until that profile is admitted, reject these forms. Ordinary user-declared methods named bind are not prohibited.

```atto
fnc add(int a, int b) -> int { return a + b; }

fnc main() -> int {
    val f = |int a, int b| -> add(a, b);
    val args = tuple(20, 22);
    return args |> f.apply;
}
```

Explicit partial application uses lexical closures, for example
`5 |> |int x| -> (|int y| -> add(x, y))`. Insufficient arguments to an ordinary multi-formal callable are an arity error, not a request for partial application. The existing separately admitted multi-parameter pipeline-lambda tuple-destructuring profile is unchanged; this amendment does not remove any established pipeline expansion behavior. Explicit `.apply` is the portable unambiguous invocation of a callable from a statically shaped Tuple or Record. Ordinary `.call(t)` and `.call(r)` pass one complete argument; they never implicitly expand a product.

## Product invocation boundary (owner direction 2026-11-27)

```atto
fnc combine(int x, int y): int { return x * 10 + y; }
val t = Tuple.of(4, 2);
val r = Record.of(y := 2, x := 4);
combine.call(4, 2); // 42
combine.apply(t); // 42, positional
combine.apply(r); // 42, named
```

No spread is required for either apply form. Named binding uses the same verified slot planner as ordinary named calls, without using labels to invent overloads. Record apply does not imply implicit Tuple-to-Record conversion, contextual conversion of an existing value, or a new default/variadic policy. This explicitly supersedes the tuple-only apply restriction in the prior draft and historical spread profile; see the positional Tuple / named Record correction in #321. A callable type that has erased names still supports positional Tuple apply; Record apply requires a retained statically verified name-bearing signature. The effect and ownership plan must be identical to the corresponding ordinary invocation; evaluation of a Record's field initializers may not be reordered to match formal slots.

## Static admission and checked lowering

- `.call` consumes the same call-item grammar and resolved signature as direct invocation, with identical arity, overload resolution, labels/defaults (only where already admitted), generic inference, ownership, receiver, effects and diagnostics.
- `.apply` takes exactly one statically typed fixed Tuple or closed Record matching the resolved fixed formal slots. Tuple elements bind by index, including complete Pair values with repeated or dynamic keys; no named fallback or implicit Pair payload extraction. Record fields bind by statically available unique parameter name, independent of field order; a Pair-valued field stays a Pair. Reject wrong arity/types, missing/extra fields, unavailable formal names, dynamic/open records, arrays, implicit omission and unproved rest expansion. No runtime key lookup or dynamic array-to-call conversion. A tuple containing one tuple-valued formal is distinct from a tuple expanded into multiple formals.
- Evaluate the base once and then the supplied arguments or tuple expression once, in established source evaluation order. For a pipeline evaluate its LHS once before its RHS. Apply evaluates the product expression and its initializers in source order, then associates checked projections with formal slots without introducing copies, moves, borrows, evaluation or cleanup inconsistent with the checked direct-call plan. An existing Tuple or Record's projections obey ordinary place/partial-move rules; do not consume the whole tuple unless the source ownership contract requires it. Reject when a safe projection/transfer proof is unavailable.
- Reuse the normal checked call plan, including effect and lifetime checks, exception/cancellation cleanup and any call-once restrictions. Resolve overloads and generic instances statically. In ambiguous or unsupported cases reject before guest emission.
- Bare intrinsic selectors cannot be captured, returned or passed as values. Use a declared wrapper or lambda when a callback is required.

## Runtime footprint gate

Lower recognized intrinsics to the same typed invocation IR used by ordinary calls, with static Tuple-index or Record-field projections for apply. The callable representation, ABI, alignment, dispatch table, per-function metadata and runtime initialization must be unchanged solely by the presence of these operations. No new per-call method lookup, boxing, refcount activity, heap allocation or indirect dispatch relative to the equivalent explicit call/projection baseline. No extra GC roots or runtime argument type checks. Existing callable environments and existing tuple storage are not charged as intrinsic-specific allocations.

Immediate Tuple or Record literals should be scalar-replaced/directly marshalled without an additional tuple object wherever the equivalent direct call can do so. An existing product may require loads according to its layout. An escaping adapter is an ordinary closure, not a mandatory runtime method table. Do not promise byte-identical instruction sequences for distinct input storage, effect ordering, calling conventions or optimization settings. Require identical canonical call lowering for equivalent checked argument plans, and measure incremental allocations, dispatch and layout. On managed targets use the equivalent host/guest baseline; do not claim native pointer sizes for all targets.


## Parenthesis-free explicit invocation (owner direction 2026-12-14)

**2026-12-15 owner amendment:** The [unparenthesized invocation contract](unparenthesized-invocation-v1.md) supersedes the direct-bare prohibition, the restriction of bare calls to intrinsic `.call`, implicit statement terminators, and same-line-only bare call operands below. Ordinary direct and nominal method calls now have a marker-free target; require an explicit statement semicolon or an explicitly grouped call boundary. The callable-specific `.apply` product contract, checked receiver resolution, signed-operand disambiguation and zero-incremental-runtime-footprint requirements are preserved. Historical narrow-profile evidence cannot certify the widened rule.

The following extension is an owner-directed TARGET, not an execution claim.

```atto
fnc add(a: int, b: int): int { return a + b; }

add.call 5, 4;
let result = add.call 5, 4;
add.call b: 4, a: 5;
let args = Tuple.of(5, 4);
add.apply args;
return add.call 5, 4;
```

The 2026-12-14 profile initially admitted only explicit dotted callable intrinsics; the 2026-12-15 amendment also targets `add 5, 4;` and ordinary nominal method calls. The parenthesized forms remain admitted; reject standalone intrinsic selectors `add.call` and `add.apply`. Zero-formal call uses `add.call()` for the appropriate zero-arity callable; no zero-argument bare invocation. Bare apply consumes exactly one product expression, never a comma list or variadic expansion. `add.call 5, 4` has two call items; `add.call(tuple(5, 4))` has one item; `add.apply args` uses the statically checked product plan.

### Deterministic comma and expression boundaries

Initial portable grammar (conservative admission; further expression contexts need separate review):

- In a statement expression, initializer, explicit return/caret operand, or explicitly parenthesized standalone expression, recognize a *root* dotted `call` / `apply` followed on the same logical line by a nonempty operand. Require separating whitespace after the intrinsic name. A following `(` always selects the existing parenthesized syntax, regardless of whitespace. Initial unary `-` and `+` may introduce ordinary argument expressions, independent of adjacency to their operand. For a statically resolved callable intrinsic they start a bare invocation; for a nominal numeric member named `call` or `apply` they retain ordinary infix meaning. Retain the existing parse for other ambiguous infix/postfix starters, indexing, member selection and terminators. A colon-labelled first argument starts with its label; the existing named argument and punning grammar applies where unambiguous.
- Parse bare call using the existing call-item parser with the current standalone expression boundary in place of its closing parenthesis. Commas at its own nesting level belong to the intrinsic, not the enclosing return sequence. Nested delimited expressions keep their commas. Reject missing/empty/trailing items, wrong arity, duplicate/unknown labels and positional-after-named items under the ordinary call rules. Bare apply accepts one ordinary expression; a top-level comma in its standalone region rejects. A bare call consumes its argument expressions through the current statement/group boundary (including ordinary infix operators); `f.call 5, 4 + 2` invokes with 5 and 6. To use the result as an operand, write `(f.call 5, 4) + 2`. For the initial profile, use parentheses around a whole bare invocation before a pipeline or other enclosing operator whose scope would otherwise be ambiguous.
- The terminating boundary is the enclosing statement terminator, admitted line end, closing block/keyword delimiter or closing standalone expression group; it is never inferred by arity or type checking. Respect existing logical-line continuation rules inside nested delimiters; the initial profile does not admit multiline bare argument lists at their own nesting level. In surrounding comma-list contexts (ordinary call arguments, tuple/record elements, comma-body/sequence steps, etc.), use a dedicated group around a bare invocation or use its parenthesized form: `g((f.call 5, 4), 10)` or `g(f.call(5, 4), 10)`. Do not reinterpret existing comma-body or return-sequence expressions without the new explicit operand marker; `return f.call(5, 4), 10;` remains a return sequence. `return f.call 5, 4;` returns the call result. No arity-dependent parsing, silent grouping or arbitrary whitespace application.
- The parser produces a candidate explicit invocation with the same call items as the delimited form; semantic resolution confirms that its base is a callable and that the operation is intrinsic. An ordinary class member named call/apply is not granted bare invocation by this amendment; existing ordinary member calls and references keep their meaning. Reject unsupported profiles or ambiguous syntax before guest emission. For formatter round trips preserve the selected bare/delimited form or insert explicit parentheses with a checked equivalent parse; never strip disambiguating grouping.


### Comparative language audit (2026-12-14)

- [OCaml](https://ocaml.org/manual/5.5/expr.html) admits juxtaposition and labelled arguments, but permits partial application and leaves application evaluation order unspecified. Atto must retain explicit invocation, fixed arity and deterministic source order.
- [F#](https://learn.microsoft.com/en-us/dotnet/fsharp/language-reference/parameters-and-arguments) distinguishes curried and tupled arguments; [its precedence table](https://learn.microsoft.com/en-us/dotnet/fsharp/language-reference/symbol-and-operator-reference/) makes application explicit in grammar. Atto preserves one ordinary argument versus explicit product expansion, not implicit currying.
- [Haskell](https://www.haskell.org/onlinereport/exps.html) uses left-associative juxtaposition with tighter binding than infix operators; its lazy curried semantics are not Atto's eager fixed-arity contract. Atto's bare intrinsic list instead takes complete ordinary argument expressions.
- [Rust](https://doc.rust-lang.org/reference/expressions/call-expr.html) uses explicit parentheses and ownership-sensitive callable traits; [function items](https://doc.rust-lang.org/reference/types/function-item.html) may be zero-sized. Preserve the existing Atto ownership/representation baseline rather than requiring Rust's representation or installing methods.
- [Scala](https://www.scala-lang.org/files/archive/spec/3.4/06-expressions.html) allows object application through an ordinary apply method; [infix methods](https://docs.scala-lang.org/scala3/reference/changed-features/operators.html) have a restricted parameter list. Atto's apply is a statically shaped product intrinsic, not Scala's ordinary method convention or automatic eta-expansion.
- [Elixir](https://elixir.hexdocs.pm/1.16.0/syntax-reference.html) admits comma-separated parenthesis-free local/remote calls with special zero-arity and anonymous-call rules; its [pipe documentation](https://elixir.hexdocs.pm/1.16.0/Kernel.html) warns about ambiguous optional parentheses. Adopt explicit grouping and stable boundaries, not dynamic apply, automatic pipe insertion or general whitespace application.

### Boundary hardening and migration checks

- Use ordinary lexer tokens and source spans (not regex substitution in production). The separator between the intrinsic name and first bare operand must contain horizontal trivia; a same-line block comment counts as trivia, but a newline anywhere in the intervening trivia (including inside a block comment) cannot introduce a bare invocation. A line comment ends the logical line. Retain existing lexical rules for nested comments and strings. Formatter must not introduce or remove an invocation by moving trivia across the boundary.
- An operand-start token that also continues an existing member/reference expression, including keyword infix/cast operators (`eq`, `neq`, `is`, `as`, etc.), must preserve that existing parse, not trigger the bare rule. Exception: an initial unary `-` or `+` after a resolved callable intrinsic starts an ordinary argument expression, including `f.call -5`, `f.call - 5`, `f.call -x`, `f.call - x`, and `f.call -(x+y)`. Horizontal trivia (including same-line block comments) between the sign and operand does not change the parse. The existing logical-line and expression-boundary rules remain in force. A callable reference is not a numeric operand; no arithmetic subtraction from a function reference is introduced. For an ordinary nominal numeric member, `obj.call -5` and `obj.call - 5` remain subtraction, including normal binary precedence, and `(obj.call - 5, 4)` retains ordinary Tuple syntax where supported. Decide from static receiver/member identity, never arity, sign spacing, speculative argument type success, or a fallback after a failed intrinsic type check. An unresolved receiver or unsupported callable profile must diagnose rather than choose a meaning by guessing. The sign uses existing unary grammar, including signed-integer limits, float handling and overflow rules. Formatter may normalize whitespace around unary signs without changing meaning. A grouped resolved bare call is not a Tuple. `f.call (5, 4)` is the existing delimited two-argument invocation even with whitespace; to pass one tuple use `f.call((5, 4))` where the established tuple syntax is admitted. `f.call` alone never invokes.
- In the initial profile, a top-level pipe in a bare invocation region is explicitly rejected with a grouping suggestion (do not silently choose a pipe target). `(f.call 5, 4) |> g` pipes the result; `f.call 5, (4 |> g)` pipes the second argument. Existing `args |> f.apply` is an immediate pipeline invocation with the piped argument. Ordinary parenthesized invocation retains the existing pipeline grammar.
- Treat postfix propagation, casts and infix operators within the argument region as part of the argument expression under ordinary precedence. To propagate/cast the result, group the entire bare invocation, e.g. `(f.call 5, 4)?`. Do not change existing return sequence, channel, tuple, lambda, mutation, or operator grammar. Comma-bearing bare lambda or sequence arguments require their own delimiters to prevent competing comma ownership; reject unsupported nested contexts rather than using arity to recover.
- Negative test cases need paired admitted controls, especially member-name collisions, named reordering (use a noncommutative function), omitted/defaulted slots, generic inference, duplicate consumption of an affine closure, partial moves from a product, exceptions during argument evaluation and explicit mutation. A compile rejection from a backend that lacks the feature is not a semantic negative pass.

A bounded independent local host model checked 33 lexical/region boundary examples and exhaustively enumerated 125 three-item positional/named/unknown-label combinations (10 admitted, 115 rejected, source order preserved for admitted plans). This is a narrow design sanity check only: it is not the Atto parser, does not implement full expression typing, and is not a formal proof or guest execution receipt. Actual compiler/formatter/IR tests remain NOT_EXECUTED.


### Grouped return sequences and ownership-qualified arguments (owner direction 2026-12-14)

Comma-return sequences remain supported in profiles that admit them. An intrinsic invocation used as an item of an outer comma sequence must be explicitly grouped as a whole, or use the ordinary delimited invocation. In particular:

```atto
return 5, (foo.call 5, 6), 4; // evaluate 5, invoke foo(5, 6), return 4
return 5, foo.call(5, 6), 4;   // same checked sequence
return (foo.call 5, 6), 4;    // invoke, then return 4
return foo.call 5, 6;         // standalone bare invocation, return its result
```

Reject `return 5, foo.call 5, 6, 4;` in the initial profile rather than guessing the invocation's arity. When a bare invocation starts a return operand, all its own top-level commas belong to it; to start an outer return sequence with that invocation, group it. The closing parenthesis of a standalone grouped intrinsic establishes the outer sequence boundary. Grouping adds neither a tuple nor a sequence node, temporary ownership transfer, extra cleanup boundary, or runtime allocation. Existing sequence rules govern intermediate-result disposal, mandatory error handling, suspension, source-order evaluation and exceptional exits; if an earlier operation propagates an error or terminates, subsequent items are not evaluated. This amendment does not enable comma returns in body profiles which independently disallow them.

Reuse the exact existing ordinary call-item parser and ownership checker for both spellings. Attached-bang ownership prefixes and contextual `mut` are legal first or subsequent bare argument starters wherever the equivalent ordinary invocation admits them, including `borrow! x`, `borrow! mut x`, `borrow! mut! x`, `mut x`, `mut! x`, `take! x`, `share! x`, `copy! x`, `copy!! x`, and other already-admitted ownership operations. Preserve attached-bang lexing, prefix operand precedence, named argument labels, explicit mutation expressions and existing profile-specific restrictions. Do not reinterpret `borrow !` or an ordinary identifier as an ownership operator. These explicit prefix forms are not excluded by the ambiguous infix/postfix first-token rule above. No new modifiers or otherwise-invalid operand/formal combinations are admitted.

```atto
inspect.call borrow! item;
adjust.call mut item;
adjust.call borrow! mut item;
consume.call take! owned;
retain.call share! handle;
inspect.call copy! item;
inspect.call copy!! item;
inspect_pair.call a: borrow! first, b: borrow! second;
```

Examples are conditional on matching verified signatures and permissions. In particular, consuming formals need the existing explicit transfer proof; sharing requires a shareable live owner/capability, not a borrowed-object promotion. The default nonprimitive read borrow, exclusivity of mutable loans, place provenance, moves, partial moves, copy and share legality, lifetime/suspension constraints, effect checks and cleanup must be identical to direct calls. A qualifier never grants extra authority. Reject use after move, overlapping incompatible loans, mutable access to readonly data, unsafe escape and unsupported operations with ordinary checked diagnostics. No implicit cloning or sharing to repair a failed plan. Preserve evaluation of the callee and supplied arguments once in source order; named slot reordering cannot reorder ownership effects. Grouping must not shorten a loan or extend its lifetime compared with the ordinary-call sequence.

For apply, preserve the single statically shaped product operand and its existing ownership/projection rules. A prefix on that operand, e.g. `f.apply borrow! args`, is accepted only if the equivalent `f.apply(borrow! args)` has a verified product/projection plan in that profile; no per-field modifier broadcast, implicit move of the whole product, extra copies, or new aggregate representation. Test direct call and both intrinsic spellings against the same checked plans, including mutable loans, consuming formals, shareable and nonshareable values, nested products, rejected double moves and cancellation/exception cleanup. Explicitly requested ownership operations may have their existing costs; the intrinsic itself adds none.

### Explicit mutable qualifier alias (2026-12-14)

The owner-approved `mut!` spelling aliases contextual `mut` (see strict ownership companion [PR #765](https://github.com/atto-lang/atto-spec/pull/765)). Wherever the ordinary qualifier is admitted, `f(mut! x)`, `f.call(mut! x)` and `f.call mut! x` normalize to the same checked invocation plan as their `mut` counterparts. `borrow! mut! x` likewise aliases `borrow! mut x`. This applies to named and later argument items, grouped return sequences and qualified product operands only when their ordinary counterparts are admitted. The bang must attach to `mut` and have following ASCII whitespace; do not accept `mut ! x`, `mut!x`, `mut!! x` or duplicate qualifiers as alternate spellings. The alias neither implies binding reassignment nor grants writable authority to readonly/frozen/shared data. Existing ordinary logical NOT and unrelated identifiers are preserved. No additional runtime operations or storage. Formatter may retain either spelling or normalize to `mut` without changing the typed plan. Unsupported backend profiles reject explicitly; paired actual guest and artifact evidence is required.

### Zero incremental runtime footprint (mandatory)

These are compile-time syntax/lowering operations, not callable instance members. Neither declaring a function nor using immediate call/apply may add a field, method slot, per-function method body, per-instance copied method, vtable entry, function object, wrapper, registration, descriptor, GC root, initialization step or reference-count operation solely for the intrinsics. This includes unused functions, named functions, bound methods and closure instances. Use existing code/receiver/environment representations and the canonical ordinary invocation IR. No additional runtime lookup, reflection, boxing, argument array, indirect dispatch, runtime type checking or allocation beyond the equivalent ordinary call with identical checked argument/projection plan. Existing dynamic dispatch and closure captures required by the underlying callable are not forbidden. Intrinsics cannot escape as values. Apply's existing aggregate storage and loads are not intrinsic overhead; immediate products must not require an extra object when equivalent direct marshaling is possible.

Require identical canonical checked call IR for equivalent plans, preservation of layout/ABI and identical dispatch path at unoptimized and optimized settings. Prove by inspection and measure allocations/dispatch/representation (including functions never using the syntax); wall-clock benchmarks are supplementary, not a proof. Backend evidence must distinguish parenthesized and bare spellings and must report unsupported/unexecuted separately.

### Additional acceptance vectors (target, NOT_EXECUTED)

| ID | Source fragment | Required result |
| --- | --- | --- |
| bare-call | `add.call 5, 4;` | 9; same checked IR as add(5, 4) |
| bare-return | `return add.call 5, 4;` | returns 9, not last argument |
| bare-initializer | `let n = add.call 5, 4;` | n = 9 |
| bare-named | `add.call b: 4, a: 5;` | binds b then a; source-order evaluation |
| bare-infix-argument | `add.call 5, 4 + 2;` | 11 |
| grouped-result | `(add.call 5, 4) + 2` | 11 |
| grouped-nested | `g((add.call 5, 4), 10)` | two outer arguments, 9 and 10 |
| bare-apply | `add.apply args;` | same product plan as add.apply(args) |
| bare-record-apply | `add.apply record_args;` | verified closed Record named projection |
| reject-intrinsic-reference | `let f = add.call;` | reject extraction, use `add::ref` |
| direct-bare | `add 5, 4;` | 9; same checked call IR (new owner target) |
| missing-comma | `add.call 5 4;` | syntax error |
| trailing-comma | `add.call 5,;` | syntax error |
| bare-apply-list | `add.apply args, other;` | syntax error |
| noncallable-member | `object.call 5, 4;` | reject if ordinary member, not intrinsic |
| sequence-preserved | `return add.call(5, 4), 10;` | evaluate call then return 10 under return-sequence profile |
| ungrouped-nested | `g(add.call 5, 4, 10)` | reject in initial bare grammar; do not guess by arity |
| layout-unused | callable type/instance with no intrinsic use | no layout or metadata change |
| layout-used | immediate bare and parenthesized intrinsic use | no new per-instance fields/slots/objects |
| effect-order | callee and arguments with side effects | once-only source order, cleanup/effects equal baseline |
| apply-shape | arrays, open records, wrong arity or erased Record labels | reject under existing apply contract |
| grouped-return-sequence | `return 5, (foo.call 5, 6), 4;` | invoke once, return 4 on normal completion |
| grouped-first-return-item | `return (foo.call 5, 6), 4;` | invoke once then return 4 |
| ungrouped-return-sequence | `return 5, foo.call 5, 6, 4;` | reject ambiguous comma ownership |
| ownership-prefix-parity | direct, delimited and bare calls with borrow!, borrow! mut, borrow! mut!, mut, mut!, take!, share!, copy!, copy!! | identical verified argument plans and cleanup |
| named-ownership-prefix | `f.call b: borrow! y, a: borrow! x` | source-order loans, checked formal slots |
| ownership-negative | consumed owners, incompatible loans, invalid sharing, unsupported moves | reject with same diagnostic class as direct call |
| apply-ownership | qualified product operand and static projections | equivalent direct projection ownership plan or reject |

## Required conformance

Execute independently on all applicable atto-source.* targets (Java/Graal, LLVM, Forge, Rust, Cranelift, .NET, Wasm, JS, Atto self-hosted, realtime and HDL where supported). Unsupported callable profiles must explicitly reject, not silently substitute another backend. Native target coverage includes i686/32-bit where supported, AMD64 and ARM64; Wasm32 and relevant managed targets use their own ABI.

- Direct/call/apply equivalence for 0/1/2/heterogeneous parameters, tuple-valued formal, void and value results, existing product versus immediate literal. Record order reversal, zero-field Record, unknown or erased formal names, named Tuple with repeated keys, whole Pair versus payload, aggregate-valued ordinary `.call` versus `.apply`, and a nested aggregate occupying exactly one slot.
- Lambda, first-class callable, escaping closure, method reference, generic specialization; ordinary functor member collision; rejection of intrinsic references; explicit partial application; pipeline single evaluation and existing tuple-lambda compatibility.
- Wrong arity/type, array or open Record instead of fixed product, extra special receiver argument, intrinsic bind on a callable without a declared metadata schema (and any unsupported binding profile), ambiguous overload, implicit currying, move-after-use, double consuming call, invalid borrow escape or suspension, effect mismatch. Include ordinary named/rest behavior only where direct invocation already supports it.
- Side-effect order and exactly-once evaluation, exceptional evaluation/cleanup, argument transfers and return/effect parity.
- Compare canonical call IR and artifact dispatch paths at unoptimized and optimized settings. Record callable representation size/alignment, allocation counts and call/dispatch counts against an equivalent direct baseline, including an existing tuple baseline and immediately invoked method references. Benchmark separately; no timing-only proof of zero overhead.

Evidence must pin compiler commit/tree, fixture identity, target, optimization flags, toolchain, generated IR/artifact, compile/run commands and actual guest results. Host models and zero-step CI are not execution evidence. No backend PASS or performance guarantee is claimed by this document.

### Symbolic refinement check (2026-12-14)

[SMT-LIB model](../formal/callable-intrinsic-refinement-v1.smt2), exact Git blob `108b72b957f223ef760cc4d2c21c305628cc9073`, checked locally with Z3 4.13.3. Ten queries: six UNSAT counterexample searches and four SAT deliberately weakened-rule witnesses; expected order `unsat unsat unsat sat sat unsat unsat unsat sat sat`. The model compares abstract mutable qualifier admission and source-order grouped-call transition to independent specification predicates; it checks no readonly escalation, no conflicting live loan, invalid spelling rejection, move invalidation and failure short-circuiting under its modeled assumptions. It does not model the complete lexer, allocation domain, compiler IR, effect system or runtime, and is not production compiler proof. Rust #2190 independently compiled and executed two real Wasm guest variants and rejected two overlapping-loan variants on the pinned compiler tree.

### Signed first operands (2026-12-14)

Owner-approved correction supersedes both the initial numeric-literal exclusion and the later attached-sign-only rule. Test both sign spellings, signed variables, grouped arithmetic, comment-separated signs, signed minimum integer, unary single-argument functions, multi-argument calls and wrong-arity rejection. Preserve subtraction and addition for ordinary numeric members with the same whitespace variants and full existing precedence. Test nominal members shadowing file functions, grouped nominal Tuple controls and callable shadowing. Require a receiver-resolution-aware parser/lowering boundary; a lexical-only Tuple preprocessor must defer ambiguous signed groups rather than irrevocably claim their commas. The formatter must not change the resolution. No extra runtime overhead or arity-directed parse. Earlier attached-sign-only compiler and reference-model evidence covers only that older restricted profile and does not certify this amendment. Backend status for the widened rule remains NOT_EXECUTED.
