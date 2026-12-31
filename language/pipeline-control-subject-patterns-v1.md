# Control-flow delimited subjects and pipeline subject patterns v1

Status: owner-approved flat-pattern and prefix-only registration target; implementation and guest execution not verified.

## Syntax

```atto
value |> match |x| over
    on 0 -> 1,
    on _ -> x * x
end;

value |> switch |int x| over
    case 0 -> 1,
    default -> x * x
end;

55 |> if |x| x > 54 then "greater" else "lesser" fi;

55 |> |x| -> x > 54 ? "greater" : "lesser";
```

**Switch uses canonical `case` and `default`; match uses canonical `on` and `on _`.** Retain existing compatibility spellings only as defined by [typed-match-switch-arms-v1](typed-match-switch-arms-v1.md). The pipeline header does not change the distinction between statement switch and value switch. No implicit fallthrough. Statement-position case blocks can explicitly return from the enclosing callable, whereas value-position arms must yield the checked result or definitely diverge.

```atto
pub fnc main(): int {
    7 |> switch |x| over
        case 0 -> { return 1; }
        default -> { return x * 6; }
    end;
}
```

In a pipeline-native header, the bars contain a single root parameter pattern, using the shared callable-pattern grammar (atto-spec #260). A bare `|pattern| -> expression` is a lambda; after `match` or `switch` the closing bar is followed by `over`, and after `if` it is followed by the condition. No new reserved keyword. A tuple pattern `|(x, y)|` destructures one input, not two formals; named-field patterns are admitted subject to the same shared pattern grammar and checks. Preserve existing subject-elided forms, typed result annotations, and established delimiters where supported. No new `(as x)` or `(bind x)` syntax is introduced here. Ternary and arbitrary-expression stages use ordinary lambdas.

## Standalone delimited subjects (approved extension)

Outside the immediate RHS of a forward value pipeline, `match |expression_list| over` and `switch |expression_list| over` are alternate subject delimiters. Their contents are expressions resolved in the existing lexical environment, not declarations. The existing undelimited subject spelling remains valid.

```atto
fnc classify(int v): int {
    return match |v| over
        on 0 -> 1,
        on _ -> v * v
    end;
}

fnc combine(int a, int b): int {
    return switch |a, b| over
        case (0, 0) -> 0,
        default -> a + b
    end;
}
```

- Determine the header mode from the immediate syntactic relationship to the pipe, never name resolution or the presence of a pipeline elsewhere in the enclosing callable. A match inside a piped lambda body is standalone unless that match itself is the immediate pipeline stage.
- In explicit-subject mode, one expression retains its original type and identity. Two or more comma-separated expressions form an ordered logical product with one component per expression. Evaluate left to right exactly once, even on default-only dispatch; stop on an exceptional or diverging evaluation and clean up already-initialized owned components according to normal rules.
- Neither form spreads arguments, changes a callable's arity, implicitly flattens nested products, or creates a new callable. A product may be represented by typed slots rather than a heap tuple, but ordinary tuple type, ownership and lifetime semantics must be preserved. Arm patterns destructure the product with ordinary pattern rules. Existing outer names remain in scope; explicit headers do not introduce names. Computed expressions do not acquire invented names.
- In pipeline mode, `value |> match |(x, y)| over` destructures one input, and `value |> match |x, y| over` is its flat shorthand for the same product. This differs intentionally from standalone `match |x, y| over`, which reads two existing expressions. No implicit spreading in either mode.
- Parse the standalone list with grammar-aware comma/bar delimiters; nested parentheses preserve grouping. For v1, an unparenthesized top-level single bar closes the header; group bitwise OR explicitly, e.g. `match |(a | b)| over`. Logical OR tokens and nested expression grammar are preserved. Reject empty lists, unresolved names and patterns used as standalone declarations. Formatter must preserve the semantic header mode and grouping.
- This extension covers standalone match/switch only; the existing standalone if grammar remains unchanged. Pipeline-native if bindings and ordinary lambdas retain their existing rules.

Acceptance cases: standalone single subject; multiple subjects and nested tuple components (no flattening); computed subjects with observable left-to-right once-only evaluation; explicit subject inside a named recursive pipeline lambda; grouped bitwise OR; standalone switch case/default; unresolved explicit subject; root arity mismatch in pipeline mode; and ownership violations across components. All require backend execution or relevant positioned rejection, not just parser acceptance.

### Delimited-header edge-case audit

- Mode is fixed during parsing from the enclosing production: direct native pipeline stage versus ordinary match/switch expression. No fallback from one mode to another after a lookup/type error. An ordinary match inside a named lambda, guard, arm, or nested call is not made a native stage by an outer pipe.
- Preserve list cardinality and nested product shape in the AST. In explicit mode `|a|` has the type of a; `|a,b|` has a two-component product type; `|(a,b),c|` has shape ((A,B),C). The latter cannot match a flat three-component pattern. Repeated explicit expressions such as `|a,a|` are permitted when normal ownership rules allow; repeated declarations such as `|(x,x)|` in binder mode reject. Do not confuse these two checks.
- A standalone `|missing|` must resolve and type-check even if every arm is a constant fallback. A pipeline root pattern must also be checked even if every binding is unused. Empty headers reject in both modes; v1 does not introduce empty unit-subject or zero-argument call semantics.
- Delimited explicit expressions are evaluated in source order into distinct typed slots. Use ordinary evaluation of each expression, not deduplication by spelling or AST equality. The same effectful expression written twice must run twice; a single expression matched against many arms runs once. Preserve nonlocal exits, cleanup and ownership, including early failure of a later component.
- No implicit conversion of `|x,y|` to `|(x,y)|` by the formatter or parser in native mode. Do not normalize standalone `|v|` into a pipeline or rewrite a nested tuple to multiple arguments. Record header mode, root arity and spans; reject unsupported constructs rather than silently changing shape.
- Trailing comma, empty entries, and ungrouped top-level bitwise OR in explicit headers are intentionally not admitted by this v1 proposal; nested tuple/call punctuation follows its existing grammar. Group the OR expression explicitly. Keep canonical switch case/default and ordinary match on/on _ rules.

Conformance PR atto-lang/atto-platform-conformance#633 contains ten additional source fixtures covering explicit scalar/product/computed/nested subjects, recursive named lambda with standalone match, native tuple destructuring, and unresolved/duplicate/arity/empty rejection. These fixtures are not execution evidence. Still require effect counters, early error cleanup, repeated explicit expressions, nested shape mismatch diagnostics, formatter round-trip and non-Copy ownership tests.

## Static and dynamic rules

- Evaluate the immediate pipeline input exactly once, even for a default-only match or unused binder. Retain the evaluated subject in a typed place or SSA value. Match and switch dispatch on the entire subject, not an arbitrary projection.
- Bind immutable lexical names by default, scoped to the stage and visible in the condition, branches, guards and arms. No leakage into later stages. Apply existing lexical shadowing policy; duplicate binders within a pattern reject. Type annotations check compatibility, not implicit casts.
- Require irrefutable patterns; reject mismatched shape, arity, refutable literal/variant patterns, inaccessible fields and incompatible annotations. Apply ordinary pattern ownership checks, including moves, loans and lifetime constraints; no implicit copy, transfer, allocation, tuple spreading or lifetime extension. Reject use of a whole subject after a partial move where illegal. Unsupported ownership cases must fail closed.
- Preserve exhaustiveness, source-order testing, guard evaluation, result joins and lazy selected-branch execution; switch retains no implicit fallthrough. A native control-flow stage has no hidden lambda. Its return target is mode-specific: value match/switch returns to the construct join; procedural match and switch return to the enclosing callable in ordinary callable bodies, under the December 1 amendment. Effects, suspension and early exits retain existing checks.
- Parse bars contextually after the control-flow keyword: a direct forward-pipe stage has one root binding pattern; a standalone match/switch has an explicit subject-expression list. Reject malformed headers and unresolved names. Preserve existing bitwise, logical, actor-stream and callable syntax. Explicit control-flow binding suppresses automatic argument insertion for the stage. For a completed conditional or ternary stage, the next unparenthesized outer pipe continues the entire result; explicitly group nested branch pipelines. Do not globally change precedence or existing multi-formal pipelines.
- Formatter preserves canonical case/default vs on syntax, typed patterns, delimiters and comments. Require parse/format/parse and idempotence.

## Audit hardening: parser, dispatch and ownership invariants

The following is a proposed refinement of the approved syntax; existing switch/match arm contracts and ordinary conditional terminator rules remain authoritative.

- Parse a native binding stage only as the immediate RHS of a forward value pipe, with one complete root pattern between the bars (flat comma headers normalize to one product root). Standalone match/switch headers use the explicit-subject grammar below. For match/switch, the optional existing result type header precedes the binding (for example `switch<int> |int x| over`); `over` follows the closing bar. For if, parse the ordinary Boolean condition and existing then/else/fi grammar, with the direct-stage relative comparison and end alias described in the approved revision. Use explicit `fi` in portable fixtures. Do not reinterpret ordinary `if` conditions, lambda bars, bitwise OR, logical OR, or an actor pipe. Accept `|x, y|` as shorthand for `|(x, y)|`, a single tuple pattern; reject mismatched input shape. No new bare or prefix binder syntax is implied.
- Keep the stage subject binding separate from arm-local pattern binders and from result annotations. A header name is in scope in guards and bodies, but never in the source expression to its left or the following stage. Arm-local names follow existing shadowing rules and cannot leak to sibling arms. Nested native stages have independent typed subject slots; closing a nested stage restores the outer lexical environment.
- Match/switch must preserve the complete original subject for dispatch. Evaluate the input before any guard, including default-only and discard-only patterns. A checked binding plan may establish read-only projections or loans before dispatch; it must not consume a field that subsequent dispatch or guards require. A backend without sound deferred move/loan lowering must reject such patterns. Do not silently upgrade a borrow into ownership or materialize an implicit copy. Release loans and destroy owned temporaries exactly once on normal exit, nonlocal return, error and cancellation; enforce existing suspension checks.
- Lower the construct to a typed subject temporary plus control-flow regions, not to a synthetic callable. Guard failure proceeds to the next arm; an unconditional fallback terminates coverage. Keep canonical switch `case/default` and canonical match `on/on _`, while retaining only compatibility forms already specified in the existing arm contract. Reject duplicate unconditional cases, extra arms after unconditional fallback, incompatible header/arm annotations and non-Boolean guards. Do not reinterpret a guarded catch-all as exhaustive.
- A statement switch may continue after the selected case completes, under existing statement rules. A value switch must produce a checked value on every normally completing path; a block that merely falls through is not a value. Explicit `return` or `^` in a value arm supplies the result to its join; in a procedural match or switch it exits the enclosing callable in an ordinary callable body under the amended statement contract, not a synthetic pipeline lambda. A return inside an actual nested lambda or task keeps its own boundary. Mixed nested procedural/value constructs require a separately resolved target-precedence rule. A subsequent pipeline stage executes only on a normal value-producing path. Preserve existing rules for break and continue; this contract introduces no new targets.
- Parse and format using complete syntax trees, including typed headers and nested bars. For a native if stage, an outer pipe after the completed conditional consumes its result; a pipe inside a branch belongs to that branch under existing delimiter/grouping rules. Do not change precedence globally, including existing ordinary callable/ternary pipelines. Test both legacy and new spellings independently.

### Additional executable acceptance oracles (pending)

Use separate source fixtures, not a single aggregate smoke test that can hide an unevaluated branch. Each positive needs a precise exit/stdout or effect-count oracle; each negative needs a relevant positioned diagnostic and no emitted guest artifact. Infrastructure failures, unsupported syntax, and unexecuted tests are separate evidence states.

- Switch nonlocal exit: cases return 42 and a later enclosing return 99 is not reached. Separate statement switch normal continuation must reach the next statement without fallthrough.
- Switch value with concise and explicit arm-return bodies: both selected results reach a following stage. A genuinely diverging arm (e.g. an escaping throw) bypasses it. A nested real lambda return must not escape the enclosing callable.
- Once-only: an effectful subject increments an observable counter; assert counter == 1 even with default-only, multiple failed guards, repeated reads and a discarded root. A trapping subject must not reach the fallback.
- Dispatch: tuple subject (10, 32), case (0, 0) versus default, and a distinct matching non-default case. Test guard order with a false first guard and true second guard, and prove unselected bodies execute zero times.
- Ownership: reject non-Copy destructive projections used again by dispatch, escaping stage-local loans, conflicting mutable loans and illegal live loans across suspension. Verify destructor/cleanup counts in supported owned cases.
- Grammar/formatter: round trip typed switch, typed arm result, nested patterns, comments, logical OR in conditions, nested stages, canonical case/default and legacy aliases; reject unresolved standalone subject names, empty/malformed bars, flat patterns with incompatible subject shape, extra explicit subject in a pipeline binding, duplicate pattern names and incompatible types. Confirm unrelated callable and actor pipeline behavior is unchanged.
- Recursive named lambda: input 10 gives 55, using an explicit return type; test both ordinary match and native pipeline match. Avoid naive Fibonacci(55) as a CI fixture (overflow for int and excessive recursion).

## Conformance targets (not executed)

| ID | Stage / scenario | Expected |
| --- | --- | --- |
| match-name | `7 \|> match \|x\| over on 0 -> 1, on _ -> x * 6 end` | 42 |
| switch-name | `7 \|> switch \|x\| over case 0 -> 1, default -> x * 6 end` | 42 |
| switch-statement | main above | return 42 from enclosing callable |
| switch-default | `0 \|> switch \|int x\| over case 0 -> 42, default -> x end` | 42 |
| if-name | `7 \|> if \|x\| x > 5 then x * 6 else 0 fi` | 42 |
| ternary-lambda | `7 \|> \|x\| -> x > 5 ? x * 6 : 0` | 42 |
| tuple-if | `(10, 32) \|> if \|(x, y)\| x > 0 then x + y else 0 fi` | 42 |
| tuple-match | `(10, 32) \|> match \|(x, y)\| over on (0, 0) -> 0, on _ -> x + y end` | 42 |
| recursive | named fib lambda with native match, input 10 | 55 |
| once-only | effectful input, repeated name/default-only stage | exactly one evaluation |
| lazy | unselected branch has observable effect | zero unselected effects |
| continuation | selected value piped into another function | full stage result |
| negative | unresolved explicit subject, duplicate binding names, malformed bars, wrong type/shape, refutable root, escaped name, non-exhaustive value switch, bad branch join, invalid ownership | positioned rejection, no guest artifact |

In addition, verify nesting, wildcard, named-field patterns, typed headers, source-order guards and case-block early returns. Link to existing work: atto-spec #260 (shared aggregate patterns); atto-lang/atto-source.java#1919 (bounded callable pattern slice); atto-lang/atto-source.llvm#941 (scalar subject-elided pipeline match); atto-lang/atto-platform-conformance#633 (pipeline guest fixture candidates); atto-lang/attolang-language-spec.md#1 (historical proposal, not canonical). Integrate rather than duplicate existing work; the legacy omitted-operand receiver syntax is not decided or expanded by this contract.

Every backend must independently compile and execute positive guest fixtures and reject negatives, with pinned exact compiler/tree, source blobs, toolchain, target and actual runner steps. Host-only checks or zero-step Actions do not establish parity. All backend evidence remains NOT_EXECUTED for this new syntax until authenticated receipts exist.

## Match guards, subject elision and arm aliases (owner-approved extension)

This section extends the match arm grammar in [typed-match-switch-arms-v1](typed-match-switch-arms-v1.md); it does not change switch labels, result annotation semantics, or callable parameter grammar. These are normative targets, not backend evidence.

```atto
pub fnc classify(int n): string {
    return n |> match over
        on 0 -> "zero"
        when n > 0 as positive -> "positive: " + positive
        when n < 0: val negative -> "negative: " + negative
    end;
}

return match (10, 20) over
    when (10 eq 10) as (x, y) -> x + y
end;
```

The four subject forms `match n over`, `match |n| over`, `n |> match over` and `n |> match |x| over` select the same evaluated subject. Only the final form creates a new header binding. Standalone `match n as x over` and `match |n| as x over` are explicit subject aliases, checked by the same irrefutable binding rules. In a direct pipeline stage, omitted subject tokens mean the immediate incoming value, not an outer variable with the same spelling. Outside that production, missing subject and empty bars are errors. Header aliases exist only in the match; preexisting lexical names retain their meanings. For a transformed pipeline subject, a guard referencing the original parameter does not thereby test the transformed value.

### Arm parsing and phase ordering

- `on x when condition -> body` retains ordinary pattern binding before guard evaluation; `on _ as x when condition -> body` is explicit whole-subject binding before the guard.
- `when condition -> body` is a wildcard guarded arm without new names. `when condition as x -> body` and `when condition: val x -> body` bind the original match subject only **after** the bool condition succeeds. The guard result is never the value being aliased. No post-guard binder is visible in its own guard, sibling arms or the next pipeline stage.
- Support `as` with default fixed read-only runtime binding, and canonical modifiers `mut`, `rebind`, and `rebind mut`, optionally followed by a type. Keep previously admitted contextual `val`, `let`, and `const` compatibility forms as described below; colon guard aliases require an explicit binding introducer. Both aliases support a single irrefutable tuple/record pattern, discards and nested destructuring under the existing shared pattern contract. Contextual const and val denote the fixed read-only incoming binding, not a constexpr initializer; the contextual legacy let denotes rebind only. None manufactures a mutable loan or changes the original subject. No implicit copy or lifetime extension.
- Distinguish top-level arm `: Type` (result annotation, unchanged) from `: val/let/const/rebind/mut binding` (subject alias), using the explicit binding introducer. Nested colons and as operators retain their expression/pattern grammar; parse the completed guard before its suffix. A parenthesized guard expression keeps any inner as/colon syntax inside that expression. Do not reinterpret an invalid result annotation as a binding. When both are present, the alias precedes the optional result annotation, e.g. `when true as x : int -> x`. Reject duplicate aliases, duplicate result annotations and malformed suffixes.
- Guards must have bool type, with no truthiness conversion. Evaluate once only after the pattern succeeds; a false guard does not bind a post-guard alias or execute the body. Pre-guard binding must not irreversibly consume the subject on a failing guard: use checked projections/loans or deferred moves, or reject unsupported ownership cases. Commit a consuming binding only on successful selection if legal under ordinary ownership rules. Preserve cleanup and nonlocal exits, with no synthetic closure.
- Treat guards conservatively in coverage; a guard proven true by compile-time constant evaluation contributes its pattern coverage. An unknown guard cannot prove coverage unless a sound decision procedure proves it. For the exact classify example, require sound integer trichotomy (zero, positive, negative) with the lexical n proven to be the unchanged subject; do not generalize this proof to transformed pipeline subjects, mutated values or arbitrary overloaded comparisons. For opaque or overlapping predicates, use match first and an unconditional fallback where needed; ordinary match retains its existing disjointness and specialization checks. Constant-false guards contribute no coverage and never execute bodies. Preserve the existing unreachable-arm policy.
- The formatter must preserve pre- versus post-guard alias placement, nested patterns, the explicit binding introducer, result annotation, pipeline header mode and arm separators. It must never synthesize an outer subject alias or change the value referenced by a guard.

### Required guest acceptance cases (NOT_EXECUTED)

| ID | Target source / scenario | Oracle |
| --- | --- | --- |
| classify-bare-pipe | exact classify above; inputs 0, 7, -7 | zero, positive: 7, negative: -7 |
| classify-explicit | same arms using standalone match n and match &#124;n&#124; | same results |
| classify-bound | named pipeline x, guards reference x | same results |
| alias-tuple | exact tuple/constant condition above | 30 |
| alias-const | match 42 over when true: const x -> x + 1 end | 43 |
| alias-runtime | match runtime int over when true: val x -> x end | original value |
| pre-guard | match (10,20) over on _ as (x,y) when x < y -> x+y; fallback | 30 |
| post-guard | guarded false first, true second with alias | second body only; no first binding effects |
| transformed | input 2, double to 4, match first over on 4 -> 42, on _ -> 0 end | 42 |
| transformed-alias | input 2, double to 4, when true as x -> x | 4, not 2 |
| lexical-guard | input 2, double to 4, when n eq 2 as x -> x; fallback | 4 |
| once-only | effectful pipeline input, false guard then true guard, two alias reads | one input evaluation |
| result-type | match 42 over when true as x : int -> x end | 42 |
| nested | tuple/record pattern, discard, pre/post guards | checked values and scopes |
| missing-subject | standalone match over / empty bars | positioned rejection |
| scope | when x > 0 as x, no outer x; sibling or later-stage alias use | positioned rejection |
| alias-shape | refutable, duplicate, mismatched destructuring or incompatible type | positioned rejection |
| const-runtime | runtime-dependent subject with contextual const alias | original value, fixed read-only binding |
| non-bool | when 42 as x | positioned rejection |
| coverage | only unknown guard, or transformed subject with unjustified coverage proof | positioned rejection |
| ownership | failed guard consumes a non-Copy field, escapes loan or creates conflicting loans | positioned rejection |
| malformed | duplicate alias, malformed colon binder, incompatible arm result type | positioned rejection |

Table rows describe test targets, not executed test receipts; expand each into independent source files, with concrete fallback arms where needed and ordinary source syntax. Require actual compiler executions and positioned semantic rejections without an artifact, plus formatter round trips, on every atto-source backend. Unsupported and unexecuted cases must remain distinguishable from semantic rejection and pass. First-class Pattern<T> collection representation and general predicate combinators remain a separate feature; this amendment does not claim their implementation.

## Unified incoming binding capabilities (2026-11-27)

TARGET, not guest-certified. Extends merged parameter-rebind #223 and coordinates with callable aggregate patterns #260 and local binding revision #307. Incoming bindings in match/switch arms and subject aliases, select/readch aliases, conditional presence bindings, callable/lambda formals and incoming destructuring use independent local reassignment and referent-write capabilities. Local declarations with initializers retain their own grammar; no global keyword rewrite.

| Incoming binding | Local reassignment | Referent write request |
| --- | --- | --- |
| `z` / `int z` | no | no |
| `mut z` / `mut Foo z` | no | yes |
| `rebind z` / `rebind int z` | yes | no |
| `rebind mut z` / `rebind mut Foo z` | yes | yes |

Canonical single-name type-first alias grammar: `[rebind] [mut] [Type] IDENT`. Existing name-first formal and pattern type annotation productions keep their delimiters; no new apostrophe or bang shorthand. Contextual marker parsing must preserve an existing identifier named rebind where unambiguous; duplicate/conflicting modifiers reject. In contexts already admitting explicit const/val as immutable incoming markers, preserve them as compatibility spellings of the fixed read-only mode; legacy let maps to rebind only where already admitted with that meaning. Never rewrite a constexpr local, local destructuring declaration, ownership marker, or existing modifier with different semantics. Formatter canonicalizes verified equivalent incoming spellings, including rebind before mut; it preserves a required explicit colon guard introducer (use as for a bare alias). A select read delimiter is already a binder position, unlike a match guard colon which can annotate the arm result. Preserve chapter 06 procedural `do select` with block arms, value `select` returning Future, and awaited/try select distinctions; this binding amendment changes none of their wait or result semantics. Type annotations check the already matched or received value; no implicit cast, new pattern test, or result-type annotation.

Examples (target syntax):

```atto
match (x + 5) over
    on foo(x) as int z -> {}
    on bar(x) as rebind int z -> { z = z + 1; }
    on baz(x) as mut z -> {}
    on qux(x) as rebind mut z -> {}
end

do select {
    when readch foo: z -> {}
    when readch bar: rebind int z -> { z = z + 1; }
    when readch baz: mut Foo z -> {}
    when readch qux: rebind mut Foo z -> {}
}
```

An incoming rebind changes only its local slot; it never writes back to a caller, scrutinee, channel or aggregate field. Mut requests checked writable access to the current referent and cannot grant ownership, turn a shared loan exclusive, change a fixed field, or bypass actor state confinement. Scalar mut without writable interior is rejected, not treated as rebind. Retain the declared type after replacement and track current origin, loan, ownership and drop obligations across branches, suspension and exits as in implicit-argument-borrow-v1. A receive obtains ownership only if its channel contract says so; an alias never creates an additional owner or implicit clone.

Dispatch uses the original evaluated subject. Pre-guard names are tentative read-only views during the guard; no rebind, mutable borrow, write or consuming action through those names until successful selection. Post-guard aliases do not exist in the guard. On a false guard release tentative loans; a winning arm may establish the requested capability only after proof. Header bindings visible during dispatch likewise cannot change the original subject used for matching; defer conflicting writes or reject. The winning select operation commits its payload once before creating its lexical binding; losing arms have no payload alias, transfer, drop or binding effect. Never extend a borrowed lifetime because a name is rebindable. Keep whole-subject/field alias conflicts, partial moves, closure escape, cancellation and sealed actor-state gates. Lower scalar rebind as ordinary SSA/frame-local slots; no heap box or tracing caused by the modifier.

Required conformance: independent read/write and rebind matrix in each incoming context; runtime contextual const/val equivalence; typed inferred equivalence and incompatible type rejection; no caller/scrutinee/field writeback; mutable referent visible only with authorized exclusive access; fixed assignment and readonly field write rejection; duplicate modifiers and binder collisions; failed guard leaves original unchanged; alias not visible in its own post-guard predicate or sibling arm; select winning read exactly once, losing arm zero acquisitions; replacement with live reborrow rejects; cleanup exactly once on failure/return/cancellation; immutable and mutable loan escape checks; format/parse equivalence including existing local declarations and lifetime apostrophes. Positive guests require actual outputs/effect counts, negatives relevant diagnostics and no artifact. All new cases NOT_EXECUTED pending compiler-specific evidence.

## Approved revision: flat control-flow binders and typed/relative conditional headers (2026-11-28)

Owner requested audit of `|x,y,z|`, `|int x|`, `|x: int|`, `if |int x| > 3 then ... else ... end`, and typed match/switch examples. This section is an **owner-approved language target**, not a compiler or guest receipt. It supersedes the earlier native multi-root rejection only for direct control-flow stages; standalone explicit subjects and ordinary callable arity are unchanged.

- A direct pipeline still takes one subject. A flat header with two or more patterns is shorthand for exactly one tuple root: `|(x,y,z)|`. Bind fixed read-only names by default; apply shared capability, typing, lifetime and irrefutability rules recursively. No flattening, spreading, hidden tuple construction, implicit copy or implicit conversion. Scalar input, wrong arity, duplicate names, empty elements, trailing comma and refutable patterns reject. A nested tuple remains nested. Standalone `match |a,b| over` still evaluates existing expressions once each, and bare lambda `|a,b| -> ...` retains existing callable arity.
- Explicit `|int x|` and `|x: int|` both constrain the incoming binding type, never the result type. Keep `match<int> |x: long| over` distinct. Parse nested generic types and record-field colons structurally; no fallback reinterpretation.
- A direct if stage with exactly one simple named root may begin its condition with a supported comparison token (`< <= > >= == != eq`, other tokens only if already specified). Insert the bound name as left operand of that initial comparison only, respecting ordinary precedence. No implicit repeated insertion after boolean operators, no scalar truthiness, no shorthand for multi-field or discard roots. Explicit `if |x| x > 3 then` stays valid. Require ordinary bool checking and single subject evaluation. The approved `end` alias for `fi` is restricted to completed direct pipeline-if grammar, including nested delimiters, with formatter preserving or canonicalizing only after equivalence is proven; no global change to standalone if.
- Use existing switch `case/default` (legacy `on` compatibility) and match `on/on _` (existing default compatibility). Empty value switch/match remains invalid; no fallback invented. Exhaustiveness, arm order, no fallthrough, result joins, lexical return boundaries and ownership checks remain unchanged.
- Lower to a typed subject slot plus projections and CFG; no hidden closure, managed allocation or runtime reflection. Preserve the original complete subject during dispatch, and release loans/owned temporaries exactly once, including exceptional/early exit and cancellation. Do not introduce a heap tuple to implement the shorthand.
- Other constructs: ordinary lambda and ternary-via-lambda are already separate grammar. Candidate future direct `guard`, `while` and scoped resource binding require separate contracts for control-flow exit, condition reevaluation and lifetime; select/readch already binds each winning operation rather than one global subject. No expansion of those grammars in this revision.

### Independent acceptance gates (NOT_EXECUTED)

| Source/scenario | Expected |
| --- | --- |
| `5 |> switch |int x| over case 5 -> x-2, default -> 4 end` | 3 |
| `5 |> match |x: int| over on 5 -> 3, on _ -> 4 end` | 3 |
| `5 |> if |int x| > 3 then 3 else 4 end` | 3 |
| `2 |> if |x: int| x > 3 then 3 else 4 fi` | 4 |
| `(10,20,12) |> match |x,y,z| over on _ -> x+y+z end` | 42 |
| Same input with `|(x,y,z)|` and typed leaves | equivalent typed binding plan/guest |
| `(10,20,12) |> switch |x,y,z| over case (10,20,12) -> x+y+z, default -> 0 end` | 42 |
| `(10,20,12) |> if |x,y,z| x < y then x+y+z else 0 fi` | 42 |
| `((10,20),12) |> match |(x,y),z| over on _ -> x+y+z end` | 42 |
| standalone `match |a,b,c| over` | existing lexical expression list, no declaration |
| scalar with flat triple, tuple arity/type mismatch, duplicate, discard-relative condition, empty value arms, leaked binder | relevant positioned rejection, no artifact |
| effectful input / default-only / unused names / false first guard / selected nonlocal return | one input eval, zero unselected effects, no continuation after return |
| nested if end/fi + match end, outer continuation vs grouped branch pipeline, bitwise OR/lambda collision | unambiguous AST and parse-format-parse |
| non-Copy projections and escaped loans / exceptional exits / cancellation | checked rejection or exactly-once cleanup |

Prove flat-to-parenthesized normalization preserves the binding tree, subject identity, typed projections, dispatch and evaluation trace by structural induction on the tuple pattern, not merely parser acceptance. Add bounded differential tests for arity, nesting, signed comparison boundaries and scope; require native/guest AOT execution, no implicit GC/closure allocation in lowered IR, and per-backend exact-head evidence. Unsupported vs semantic rejection vs infrastructure failure must remain separate. Existing conformance #633/#714 and Java #1914, LLVM #941/#1071, Rust #752, Forge #297 and JS #176 cover related slices, not complete support of this candidate.

### Owner follow-up: keep unwind registration separate (2026-11-28)

The owner affirmed the preceding control-flow direction (flat binding patterns, typed headers, relative conditional and proposed other-construct direction). Guard/while/resource contracts remain separate before implementation. Do not extend native control-flow binding headers to defer or recover. Instead admit the direct, unparenthesized **ordinary factory** spelling:

```atto
defer 5 |> |int x| -> || -> {
    // registration-time x, unwind-time body
};

recover 5 |> |int x| -> |err, context| -> {
    // registration-time x, recovery-time err and context
};
```

This is an approved spelling extension to the existing parenthesized factory forms in #77 and Rust #693, not a new unwind mechanism. The entire RHS is the factory; registration consumes its resulting callback, not its execution result. Evaluate input/factory once at registration, commit registration only after capture succeeds, execute the callback only at the existing unwind/recovery point. Inner parameters are zero-argument for defer and ErrorView/RecoveryCursor for recover (context is a lexical name, not a new type). Preserve existing error eligibility, handler ordering, ownership, effect bounds, lifetime, and cancellation contracts. No new recovery capability or implicit heap closure. Statically lower nonescaping captures into checked unwind frame slots where possible, with deterministic destruction; reject unsupported escapes or storage requirements instead of falling back to managed allocation. No general unparenthesized multi-stage registration chains implied. Test both balanced parenthesized and direct spellings, registration timing, nested lambda association, callback arity, failed registration, LIFO, no normal-path recover, nonescaping recovery views and exact capture destruction. No compiler tests executed for this spelling.

### Lexical unwind scope decision (2026-11-29)

Supersedes the earlier proposed input-first aliases. Both bare `5 |> defer` / `5 |> recover` and complete input-first factory registration are invalid. A function or lambda stage owns its own lexical frame. Its successful return runs local deferred cleanups and retires its recovery handlers; later caller errors cannot reactivate them. A keyword-first registration may evaluate a stage as its capture input and installs a callback only after the stage completes successfully. No implicit parent-scope registration, dynamic registration transfer, managed closure, or extra runtime allocation is implied. Native match/switch/if stages instead use lexical CFG regions (not synthetic function frames). Keep guard/while/resource syntax as separate proposals. See defer-recover-unwind-v1.md for full exception dispatch, cancellation, and ownership rules.

Require actual guest traces for local cleanup before caller resumes, retired recovery, failed capture, nested lexical cleanup and no artifact on prohibited input-first forms. A bounded reference model does not certify emitted code.

### Bounded lexical-frame verification (NOT compiler evidence)

`tests/pipeline-unwind-scope-model-v1.mjs` compares an operational frame stack against an independent closed-form trace oracle for every pair of parent/child registration sequences of length zero through four, three parent exit modes, and three prefix capture outcomes. Executed in the authoring JavaScript runtime: 8,649 cases; 8,370 transfer-mutant discrepancies and 2,883 partial-install-mutant discrepancies. The child returns normally; the parent may return, raise or cancel, or fail capture. This is not a proof of arbitrary exceptional child exits, recovery delegation, suspension or production code generation. Preserve static frame ownership, no transferred child slot, and no partial registration after capture failure.

### Exception dispatch and ordering verification

The corrected `tests/pipeline-unwind-scope-model-v1.mjs` separates defer and recovery phases, with a deliberate interleaving mutant. Executed bounded counts: 8,649 cases, 8,370 registration-transfer discrepancies, 2,883 partial-registration discrepancies, 2,480 interleaving discrepancies. The previous reference incorrectly permitted interleaving and is superseded.

`tests/pipeline-exception-dispatch-model-v1.mjs` models three frames, zero through two registrations per frame, safe synchronous cleanup, unhandled throw, catches at two depths, and cancellation. An independent trace oracle checks pinned recovery lifetime and original error identity; 8,788 cases passed, with 3,770 eager-recovery, 1,085 cursor-replay and 2,170 error-replacement mutation discrepancies. These bounded host models do not certify continuation resumption, raise dispatch, arbitrary nested scopes, fatal cleanup failures, production compiler output, or allocation behavior. No backend status promoted.
