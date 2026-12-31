# Collection comprehensions v1

Status: PROPOSAL. Full compiler qualification remains pending. Tracks #860 and atto-platform-conformance#51. This does not amend normative grammar until reviewed.

## Reconciliation
Reuse inline-collection-literals-v1, unit-tuple-record-v3, collection-storage-contract-v1, current ownership and lifetime contracts, and chapter 23 pull/push collections. Preserve existing List identity; persistent versus growable List remains unresolved in the storage contract. Do not infer a new representation. Map entries use =>, not identifier-colon Record fields. Set and lazy-generator syntax remain separate follow-ups.

## Syntax decision

The projection-first form is withdrawn. A bare list element followed by
`for` is a syntax error, including across newlines. Do not treat this form
as an alias, a formatter target or a positive AOT fixture. Existing list
literals, indexing, conditional expressions and iterator statements retain
their meanings. The replacement below is a draft.

## List comprehension forms

Use `list!` for a list comprehension in a local initializer. The long forms
`std.comprehension!` and `std.comprehension(...)` share the same body grammar
and list semantics. The short form is list-specific. No global keyword,
implicit callback, macro expansion or runtime lookup is required.

```atto
val List<int> squares = list! for x in numbers, when x > 3, -> x * x;

val List<int> other = std.comprehension(
    for x in numbers,
    when x > 3,
    -> x * x);
```

```ebnf
qualified_head = "std", ".", "comprehension" ;
expression_form = qualified_head, "(", body, ")" ;
local_initializer_form = ("list" | qualified_head), "!", body ;
body = generator, ",", { qualifier, "," }, projection ;
qualifier = generator | guard ;
projection = "->", expression ;
generator = "for", identifier, "in", expression ;
guard = "when", expression ;
```

Recognize `list! for` only at the start of a direct local initializer.
An ordinary identifier `list`, calls such as `list(1)` and member access
such as `items.list` retain their grammar. Neither `list(...)` nor `std.comp`
is an alias for this construct. No additional spelling is implied for
other collections.

The bang must touch the preceding name and be separated from `for`. In this initial profile the bang
form occupies a complete local initializer after `=`. Its semicolon belongs
to the declaration. Use the delimited `std.comprehension(...)` form for nesting. Parentheses around a bare `list!` do not grant it expression placement. The first token after
the opening delimiter must be `for` to enter this grammar. Ordinary
`std.comprehension(1, -> 2)` keeps its zero-argument lambda. Within the body only
a clause boundary consumes the projection arrow. Nested calls and list
literals own their internal commas. Require exactly one final projection,
no trailing comma and no fat arrow. A guard applies to the bindings in
scope at its position. Normalize aliases before type checking. Require
resolution of the qualified forms to the actual standard intrinsic before lowering. Shadowed
names must never gain intrinsic privileges.

Before adopting a spelling, show how the parser selects it using tokens
alone, without type information, whitespace heuristics or speculative
execution. Check nested expressions, ordinary list and array literals,
indexing, conditional expressions, loop scopes, function types, lambdas,
map entries and generator boundaries. Test strict and compatibility modes
and require parse–format–parse equivalence for every admitted form.

Compile through the normal checked AOT pipeline. A rejected program must
produce no executable. For positive cases run the emitted guest without
source access or interpreter fallback and compare with an explicit loop,
including side effects and cleanup. Parser acceptance alone proves neither
guest execution nor grammar uniqueness.

## Comprehension terminology

A **comprehension expression** constructs one collection value. All three
spellings have the same value semantics. The bang spelling
has a restricted placement. The initializer is an expression, while the
surrounding binding and its terminating semicolon belong to the declaration.

```atto
val List<int> products = list!
    for x in xs,
    for y in ys,
    when x > y,
    -> x * y;
```

The **comprehension body** is the ordered clause sequence following `!` or inside the parentheses.
It has no independent value and cannot be passed around as an argument list.
Its **clauses** are syntactic parts of this expression. Each generator or
guard is a **qualifier**. The body ends with exactly one **projection clause**.

| Fragment | Syntactic role | Meaning |
| --- | --- | --- |
| `for x in xs` | Generator clause | Evaluate the source expression `xs`, then bind `x` for each element. |
| `for y in ys` | Generator clause | Evaluate `ys` once per surviving outer binding, then bind `y`. |
| `when x > y` | Guard clause | The predicate expression `x > y` must be Boolean. False skips all following clauses for this pair. |
| `-> x * y` | Projection clause | Evaluate the projection expression `x * y` once per surviving pair and append its value. |

Only operands are ordinary expressions within these clauses. A binder is
a declaration site. Its own source sees the preceding scope. A qualifier
does not construct an intermediate collection. The projection determines
the element type subject to destination constraints. For `xs = [3, 1]`
and `ys = [2, 1]`, the products in order are `[6, 3]`.

The [expression-start lambda rule](../spec/16-lexical-and-grammar-reference.md)
continues to apply inside operands. For example, `std.comprehension(for x in xs, -> -> x)`
has one projection whose operand is a zero-argument lambda. Its capture
lifetime and destination type require checking. A second comma followed by
another projection is invalid. A clause sequence outside the comprehension
construct is invalid as an expression. None of these terms adds a token.


## Typed semantics
Evaluate each source exactly once per activation of its enclosing clauses, obtain its iterator once, then advance in source order. Each generator binds a fresh lexical variable; its own source is evaluated in the preceding scope. Each guard requires bool and runs only when preceding clauses succeed. Projection runs once per accepted tuple. No implicit parallelism, sorting, deduplication, cloning, or truthiness. Infer element type statically, even when zero elements are produced; contextual type must be compatible. Reject unresolved types. Preserve existing collection identity and expected-type rules.

### Inferred result and clause boundaries

```atto
val flags = list! for x in xs, -> x > 1;
val selected = list! for b in flags, when b, for n in [2, 1], -> n * 3;
```

For `xs: List<int>`, the first projection determines `List<bool>` and the
second determines `List<int>`. Type check every clause in lexical order,
including unreachable projections and guards after a constant false guard.
An explicit destination must agree. No generator binding escapes the body.

Reject `consume(list! for x in xs, -> x, other)` at the initializer boundary.
In `consume(std.comprehension(for x in xs, -> x), other)` the closing
parenthesis ends the comprehension before the argument separator. This
example specifies parsing only. General callable lowering is a separate
implementation requirement.

## Storage and effects
Use the existing destination construction protocol. Array<T,N> requires exactly N outputs; FixedVector<T,N> at most N. A filtered source cannot assume exact cardinality. Checked arithmetic for extent, capacity, bytes and logical length even for zero-sized elements. Do not pre-traverse an effectful iterator to count elements. Reserve only when permitted by allocation effects and observable failure semantics. No implicit heap fallback. Eager unbounded sources require a finite bound or explicit limiting operation under the proposed v1 profile; the compiler must not claim termination solely from a finite output cap. Lazy sources remain subject to chapter 23 demand rules.

Use existing take!/borrow!/copy! rules, not implicit copies. Reject escaping loans, invalidated iterators and use after move. On failure or cancellation destroy initialized destination elements, current owned temporaries and owned iterator state exactly once according to existing cleanup ordering. Never drop uninitialized slots or consume unvisited elements by invoking their projection. Preserve error kind and scheduler cooperation. No suspension while incompatible loans are live. Initial profile is synchronous; async and GPU execution require separate contracts.

## Lowering
Typed ComprehensionExpr retains source spans, clause scopes, destination type, effects and ownership. Lower into ordinary typed loop/control-flow IR with explicit cleanup edges before backend code generation. Full AOT, no runtime source evaluation. Fusion/vectorization must preserve observable order, errors, ownership, allocation effects and cancellation/cooperation obligations.

## Acceptance
Shared fixtures must cover empty sources, nested dependent sources, interleaved guards, once-only source evaluation, side-effect ordering, shadowing, non-bool guards, non-iterables, incompatible output types, malformed/mixed literals, move/borrow failures, exact and exceeded capacity, zero-sized elements, overflow, partial cleanup, and scheduler cooperation. Compare real compiled guests to explicit-loop oracles. Negative fixtures require relevant diagnostics and no executable artifact where compilation must fail. Record exact source/compiler tree and actual guest results per backend. Host models never count as guest proof.

Mini: only existing supported allocation-free profiles; no mandatory new runtime machinery. Track execution per backend and fixture. A bounded profile result does not qualify the general compiler.
