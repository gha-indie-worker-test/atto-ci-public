# Explicit invocation and static callable transformations v1

Language target for scoped calls and explicit zero-argument invocation. Additional transformation and alias forms remain draft. This document does not certify any backend. Relates to #903 and #912.
Read with [qualified lookup](implicit-receiver-qualified-calls-v1.md),
[ownership vocabulary](ownership-vocabulary-v1.md) and [generic callables](generic-callables-v1.md).

## Callable intrinsic rules

These rules govern every backend and supersede earlier operation-reference examples.

1. Virtual operations are compiler intrinsics resolved on a typed callable.
2. An intrinsic has no independent callable identity. Reject extraction and
   transformation, including through grouping, aliases or dotted intrinsic spelling.
3. `::ref` selects a declared function or a legally bound method without executing it.
4. A completed partial application, curry stage or composition is a callable.
   Apply the same rules to its resulting signature, captures and effects.
5. A single terminal `::do` or `::call` may invoke a selected transformation or
   metadata query. It belongs to that invocation. Reject stacked markers such
   as `f::compose::call::do! g`. Ordinary qualified paths retain normal lookup.
6. A zero-argument virtual invocation requires an attached `!`. Reference
   formation takes neither arguments nor a bang. A real method named `arity`
   can be referenced as `obj.arity::ref` if accessible and legally bound.
7. Every operation must work in a fully ahead-of-time compiled program.
   Runtime captures may populate typed environments. Execution must never
   require dynamic code generation, reflection or JIT specialization.

For example, reject `sub::partial::ref` and `sub::partial::curry!`.
In `const f = sub::partial $, 5; const h = f::ref;`, the first statement
completes the transformation and the second selects its result.
`f::arity!` and `(sub::partial $, 5)::arity!` both yield one for binary sub.
8. Compiler-recognized library declarations retain ordinary first-class
   function semantics. Both implicit and explicit references, transformations,
   metadata and generic specialization must survive optimization.

### Standard library callable declarations

Resolve the declaration before choosing any intrinsic optimization. An
ordinary library function such as `Fnc.compose` has callable identity.
The virtual operation in `inc::compose` has none. Rule 2 still rejects
`inc::compose::ref` and `inc::compose::curry!`. Never confer standard
library behavior on a shadowing user declaration by spelling alone.

```atto
const compose = Fnc.compose;
const also_compose = Fnc.compose::ref;
const partial = Fnc.partial::ref;
const arity = Fnc.arity;
const add_five = partial(add, $, 5);
const transform = compose(inc, twice);
const count = arity(add_five);
```

For the same declaration, adding `::ref` preserves type and identity.
These bindings perform no invocation. Retain generic declaration identity
through aliases and specialize at statically resolved uses. Resolve overloads
before querying a signature or arity, transforming a function, or passing it
to a context requiring a concrete signature. Reject unresolved ambiguity.
For a resolved binary composition declaration, `Fnc.compose::arity!` is two,
`Fnc.compose::partial inc, $` binds the outer function and
`Fnc.compose::curry!` produces two unary stages.

Only the resolved partial application operation or a proven alias of the
corresponding library declaration admits partial slots. Keep existing curry
slot rules. A placeholder is syntax and cannot be stored as a runtime value.
Preserve ordinary evaluation order, ownership, effects and receiver identity.
Direct calls may share virtual lowering. A reference used indirectly must
have an AOT implementation under its resolved calling convention.

## Scoped invocation and metadata

```atto
foo::call 5, 3;
foo::do 5, 3;
const n = foo::arity!;
const sig = foo::signature!;
const add_five = foo::partial ::, 5;
const curried = foo::curry!;
const composed = inc::compose twice;
const pipeline = inc::and_then twice;
const text = (foo::call 5, 3).to_string();
```

For callable values, `::call` and `::do` with operands perform the same
checked call as `foo(5, 3)`. Neither a bang nor `.!` is required. Prefer
the direct spelling above. Explicit marker variants do not change binding.
An attached terminal bang invokes with zero operands, as in `clock::do!`
and `clock::call!`. Never synthesize an invocation at a terminator.

```ebnf
virtual_name = "partial" | "curry" | "compose" | "and_then" | "arity" | "signature" ;
marker = "do" | "call" ;
scoped_head = designator, "::", ( marker | virtual_name, [ "::", marker ] ) ;
direct_call = scoped_head, horizontal_separator, item, { ",", item } ;
empty_call  = scoped_head, attached_bang ;
```

These productions describe the direct forms. Parse a contiguous qualified
designator before classifying it. A scoped operation is available only on
a statically resolved callable. Preserve namespace and type qualification,
including real qualified functions named `call`. Distinguish `!=` from
postfix `!`. A separated bang cannot complete an empty call. The postfix
bang is distinct from a prefix keyword operator such as `take!`.
Ordinary `clock!`, `obj.tick!`, `foo.! 5, 3` and `obj.foo.! 5, 3`
retain ordinary call resolution. Keep conventional parentheses for ordinary
calls and established dotted intrinsics, including `clock.call()`.

`::arity!` returns the integer count of declared input slots of the
resolved signature. Count a tuple parameter once, omit the bound receiver
and captures, and count only remaining inputs after partial application.
A curry stage has one input. `::signature!` yields an immutable description
of that same callable's ordered parameter types, modes, result and effects.
The representation is implementation-defined. Neither operation executes
the target or inspects captured data. Evaluate an effectful receiver once,
even when folding its metadata. Require a uniquely known signature. Reject
unresolved overloads and unavailable metadata. No dynamic lookup is needed.

Reject bare `foo::arity` and `foo::signature`. Both require invocation.
Reject operands supplied to either metadata operation. A real `obj.arity!`
uses ordinary member lookup. Never rewrite it to scoped introspection.

See the [executable cases](https://github.com/atto-lang/atto-platform-conformance/tree/main/fixtures/callable-virtual-v1)
for positive controls, rejected programs and expected results.

## Explicit callable references

```atto
const f = sub::ref;
const callback = ops.reflect::ref;
const n = sub::arity!;
const sig = sub::signature!;
register_callback(ops.reflect::ref);
const value = f(47, 5);
```

```ebnf
explicit_reference = callable_designator, "::ref" ;
```

`::ref` explicitly selects a callable value. It supplies no arguments and
never calls the selected target. A bare reference remains legal wherever
unambiguous. The explicit spelling requires a reference even where a
marker-free call might otherwise be considered. A callback argument ends
at its enclosing comma or closing delimiter. Preserve the explicit suffix
and grouping on formatter round trips.

Parse a complete path before resolution. Recognize the attached suffix
contextually after a callable designator, including an accessible bound
method or a completed callable result. Preserve ordinary qualified
lookup for a namespace member named `ref`, ordinary `obj.ref` and ownership
operators. Never retry a failed qualified lookup as a selector. The suffix
cannot be a partial slot. Neither a trailing dot nor `::cb` selects a
reference. Invocation-only `::do` cannot be extracted, even with `::ref`.

The suffix terminates the ungrouped designator. Diagnose `f::ref!`,
`f::ref()`, `f::ref x` and repeated suffixes. To invoke the result, name
it or use a separate grouped call such as `(sub::ref)(47, 5)`.
Reject `sub::arity::ref` and `sub::signature::ref` before code generation.

### Resolution and lifetime

1. Resolve visibility, receiver and overloads under the
   [normal static selection rules](../spec/27-aot-overloads-nested-and-binary-patterns.md).
   An expected callable type may supply input arity and eligible nominal
   enum identities. Never dispatch by result or effects. Reject remaining
   ambiguity and unresolved generic arguments. Check the complete selected
   signature, including modes, result, effects and invocation capability.
2. Evaluate the receiver expression once at reference creation. Bind its
   identity as self. No explicit bind, extra self parameter, receiver
   substitution or later re-evaluation is permitted. A static function
   captures no self. This selector does not add type-qualified extraction
   of unbound instance methods.
3. Apply closure capture rules at selection. A shared loan must remain
   live, an exclusive loan must remain exclusive and a consuming capture
   permits at most one call, including through aliases. Reject escaping
   local borrows, incompatible callback storage and reuse after consumption.
   Release captures exactly once on drop or consumption, including failure.
   Do not silently clone the receiver or promote a borrow to shared ownership.
4. Preserve actor isolation and sealed-state boundaries. Reject direct
   capture of isolated guest memory across actors and escape of a sealed
   state loan. A reference grants no additional authority to invoke an
   actor or bypass its mailbox.
5. Lower like the equivalent bare reference. No extra allocation, dynamic
   lookup, reference counting or adapter is required by this spelling.
   Check receiver evaluation count, dispatch, cleanup, formatter stability
   and allocation against the bare form before claiming backend parity.

## Invocation

```atto
server.start::do!;
server.start do!;
client.connect do! config;
return sub.! 19, 5;
```

Keep ordinary parentheses. At an expression root, a callable designator followed by
an attached `.!`, `.do`, `.do!`, `::do` or `::do!`, or by whitespace and
contiguous `do!`, starts an explicit call. Preserve the chosen spelling in formatting.
A marker alone at a terminator requires a bang and supplies zero arguments.
Reject bare `f.do;` and `f::do;`. Ordinary `f()` remains valid. Require whitespace before
the first supplied argument. Separate positional or permitted named arguments by commas.
Never decide comma ownership by looking up arity. In v1 keep ungrouped arguments
on the marker line. Use parentheses for multiline calls.

* Read arithmetic and member access inside arguments. A top-level pipeline consumes
  the complete call. Thus `sub do! 20, 2 + 3 |> twice` means `twice(sub(20, 2 + 3))`.
* Use `(sub.do 19, 5).format()` to chain off the result. Group nested bare calls,
  including those inside another argument list. Reject `sub.do sub.do 20, 1, 5`.
  Write `sub.do (sub.do 20, 1), 5`. A separated group is an argument expression.
* Virtual `.do` invokes on access and has no extractable member value. Reject
  `f.do()`, `f.do.!` and `f do!()` for this virtual operation. Preserve an actual
  nominal method named `do` on an unrelated receiver, including `new C().do()`.
  Preserve ordinary method lookup before applying virtual-member rules.
* Keep contiguous ownership and other keyword bangs intact. No new `f! x` form.
  Preserve existing qualified, implicit receiver, actor, permission, visibility,
  generic and effect checks. Resolve the same operation as the parenthesized call.
  Evaluate the receiver once and arguments once in source order.
* Missing required arguments are errors. Never infer partial application, tuple
  spreading or currying from a comma, pipeline or arity mismatch.

## Virtual selection and composition

```atto
const composed = increment.compose::do double_value;
const transform = increment.and_then::do! double_value;
return (composed::do 5) + (transform.do 5);
```

For increment(x) = x + 1 and double_value(x) = 2 * x, these produce 11
and 12 respectively. The sum is 23. For a unary pair f and g, compose computes
f(g(x)) while and_then computes g(f(x)). Check the intermediate type and preserve
the invocation order and effects. Capture the two callable values once at
construction. Do not run either function until the resulting callable is invoked.

Use `::` for explicit compiler-defined callable member selection. Retain dot
access as shorthand on eligible callables. The following forms are equivalent
when increment resolves to the same function.

```atto
increment.compose.do double_value;
increment.compose.do! double_value;
increment.compose::do double_value;
increment.compose::do! double_value;
increment::compose double_value;
increment::compose::do double_value;
increment::compose::call double_value;
increment::compose::call(double_value);
```

A terminal marker invokes the preceding intrinsic directly. For example,
`increment::and_then::call double_value` constructs a callable. Group or
bind a completed invocation before operating on its result.

A scoped virtual operation with arguments can omit both the invocation
marker and parentheses at an expression root. Require whitespace before
the first argument and use the same comma and grouping rules as `::do`.
These pairs describe identical calls.

```atto
const add_five = add::partial $, 5;
const also_add_five = add::partial::do $, 5;
const curried = add::curry $, $;
const also_curried = add::curry::do $, $;
```

To invoke a scoped virtual operation with zero arguments, require an attached bang.
Accept `add::curry!`, `add::curry::do!` and `clock::call!`. Reject
`add::curry`, `add::curry()` and `clock::call()`. This restriction does not remove existing dotted `.call()` support. Ordinary `clock()` and real methods such as
`new C().curry()` keep their usual behavior. A short member bang such as
`::curry!` terminates an empty argument list. Use `::do!` if a bang is
desired with explicit operands. A bang never supplies a missing operand.
Reject `increment.compose::do!;` and `increment.and_then::do!;` because both
transformations need one callable. A zero-argument transformation such as
`sub::curry::do!;` is valid on a binary target. Reject `increment::compose::curry!`
because it targets the intrinsic itself, regardless of arity. To curry a result,
first construct a callable with an eligible signature.

Parse qualified paths before resolving their meaning. Preserve namespace
lookup for `pkg::` and `imports::`. Do not retry a failed qualified lookup
as virtual dispatch. In `sub::partial::do $, 5` both `::` separators belong to the
designator. A separate `::` token occupying an entire immediate positional partial
slot is a hole, equivalent to `$` there. For example, `sub::partial ::, 5`
leaves the first input open. After trivia the next token must end the slot
(comma or closing boundary). A separator in `pkg::value` remains qualification.
Never join `: :`, match text in a literal or comment, or accept `(::)` as
a hole. Reject standalone `::` in ordinary calls, nested expressions and
explicit curry lists. Preserve slot spelling and spacing before a bare hole.

## Partial application

```atto
const minus_five = sub::partial do! $, 5;
const from_nineteen = sub::partial(19, $);
const pick = digits::partial::do $, 2, $, 4;
return pick.do 1, 3;
```

Only an immediate positional argument of the compiler-defined partial or curry operation
can be a hole. The slot marker must be the entire slot after removing
trivia. Keep its span in a dedicated syntax node. Give it no value, type or
runtime encoding. Confirm the virtual operation in resolution before lowering.
Reject holes in ordinary or user-defined methods. Never rewrite source text.

| Input slot | Interpretation |
| --- | --- |
| `$` or (partial only) `::` | One unbound parameter |
| `pkg::value`, `imports::helper()` | Ordinary qualified expression, subject to normal lookup and typing |
| `:name` | Named argument pun, excluded from positional partial v1 |
| `$$`, `$1`, `$x`, `($)`, `$ + 1` | Malformed slot, reject |
| `other($)` | Illegal nested hole in an ordinary call |
| `"$"` | String literal, where type-correct |

Do not change `$` or `::` in declarations, qualified paths, strings or comments.
A nested independently valid partial owns only its own immediate slots.
Never join spaced colons or split qualified paths in the formatter.

V1 proposes a unique fully resolved fixed signature, explicit slots for every
formal, at least one bound argument and at least one hole. Reject ambiguous
overloads, implicit defaults, variadics, named slots and unresolved type arguments.
Suggest an ordinary call for no holes and the original function for all holes.
Do not silently substitute either. Preserve parameter types and order by taking
the unbound subsequence left to right. For slots [hole, B, hole, D], invocation
with [A, C] calls the target with [A, B, C, D]. Arity counts parameters, never
the fields of one tuple parameter.

## Currying, capture and AOT

```atto
const curried = sub::curry($, $);
const stage = curried do! 19;
return stage.! 5;
```

Use `sub::curry::do!;` or `sub::curry!` to infer the stages. An optional
explicit list such as `sub::curry::do $, $` asserts exactly one stage per
formal in declaration order. Each slot must be a standalone `$`. Both forms
generate identical calls. Reject missing or excess slots and mixed lists
such as `sub::curry($, 5)`. Use `sub::partial($, 5)` to bind a value.
Unlike partial application, explicit currying leaves every input open.

For a resolved signature (A,B,C) -> R generate
A -> (B -> (C -> R)). Each stage accepts exactly one argument. Invoke the
target only at the last stage. Do not flatten an already callable return type.
Initially require at least two fixed parameters.

Evaluate the callable and bound arguments at construction, once in source order.
Evaluate each curry operand at its own stage. Preserve exceptions, cancellation,
suspension, destruction on partial initialization failure and drop of unused
environments. A consuming capture constrains reuse, exclusive borrows require
exclusive invocation and captured loans cannot escape. Preserve actor isolation
and sealed state. Direct method invocation does not implicitly create an escaping
method reference. Require a legal bound receiver for callable transformations.

Generate code and typed environment layouts before execution. Runtime values
may populate environments. No JIT, runtime source generation or reflection is
required. Fuse stages only when evaluation, lifetime, effects and ownership are
preserved. Unsupported cases must diagnose. A guest implementation must compare
ordinary and explicit calls, verify negative cases and run its emitted artifacts.
Test noncommutative targets, all proper masks through arity six, repeated calls,
dynamic captures, stage order, destructor order, overload ambiguity, failed
construction, escaping loans and single-use violations before claiming full parity.

## Mixed function and method chains

Given unary integer functions `inc` and `twice`, a fieldless class `Ops` with
public methods `diff(a,b)` and `reflect(x)`, and an integer input `x`:

```atto
const ops = new Ops();
const minus_three = ops.diff::partial($, 3);
const first = inc::and_then(minus_three);
const final_step = first::compose(twice)::and_then(ops.reflect);
return final_step::do x;
```

The result must match `ops.reflect(ops.diff(inc(twice(x)), 3))`. Each step
consumes its predecessor's result once. A checked overflow in any step stops
the chain even when a later step would have reversed the arithmetic.
A second partial application binds only the remaining slots. Currying a
partial uses the remaining arity. A curry stage with one parameter left
can participate in unary composition.

For method operands, require a statically selected accessible method with
a legal receiver. Reject unresolved overload sets and value escapes outside
the supported profile. A bare method operand such as `ops.reflect` binds
the receiver. `ops.reflect()` requests a zero-argument invocation.

The JS program-v2 draft tests unique public integer methods of fieldless
classes with empty constructors, where receiver identity cannot be observed.
It emits ordinary checked calls and may reconstruct these inert receivers at
use sites. This optimization does not extend to stateful objects, constructors
with effects, actor endpoints or lifetime-sensitive captures. The JS profile
bounds expanded chains at 64 stages and also enforces expression budgets.
These bounds are implementation limits.
