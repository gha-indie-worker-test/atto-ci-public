# Lambda return type annotations and body syntax (v1)

**Canonical typed inline syntax:** `|parameters| => ReturnType -> expression` (merged #172). The historical colon annotation is a compatible alternative. The optional
`=> ReturnType` annotates the lambda's result, *not* its arguments. Inference
is preferred wherever context and the body determine the result type.

```atto
val values = rx.Observable.from_iter([1, 2, 3, 4, 5]);
val small_doubled = values
    .filter(|n| : bool -> return n < 4;)
    .map(|n| : int -> return n * 2;)
    .take(2);
```

## Parameter delimiters and zero-arity shorthand (normative)

Every parameterized anonymous function expression MUST delimit its parameters with
matching `|` tokens. The explicit zero-parameter form `|| -> body` remains valid.
Issue [#393](https://github.com/atto-lang/atto-spec/issues/393) adds exactly four
zero-arity shorthand forms: `-> expression`, `-> { statements; }`,
`|| { statements; }`, and `{ -> statements; }`. These are first-class lambda
expressions, not special call syntax or an implicit Unit parameter. The exception
applies in bindings, arguments, returns, and expression arms; it does not permit
undelimited named or wildcard parameters.

```atto
const fnc exactly_one = |_| => int -> 5;       // valid: one ignored parameter
const fnc exactly_zero = || => int -> 5;        // valid: zero parameters
const fnc named = |x: int| => int -> x + 5;    // valid: named typed parameter
const fnc typed = |int x| => int -> x + 5;     // valid: type-first parameter
```

The following MUST be **syntax errors**, including when the lambda would be
otherwise well-typed:

```atto
const fnc invalid_one = _ : int -> 5;          // missing both pipes
const fnc invalid_two = _ -> 5;                // missing both pipes
const fnc invalid_three = x : int -> x + 5;   // missing both pipes
const fnc invalid_four = x -> x + 5;          // missing both pipes
```

The standalone `_` remains a wildcard *parameter* only inside a pipe-delimited
parameter list; it is not an arity-polymorphic lambda head. `|_|` accepts
**exactly one** ignored parameter; `||` accepts **exactly zero**; `|_, _|`
accepts **exactly two**. The type checker must not reinterpret a missing-pipe
expression as a callable, and the formatter must not silently repair it.
Ordinary uses of `_` outside the lambda-head grammar remain governed by their
own syntax rules. This is a syntax acceptance requirement, not evidence that
any backend currently executes closures.

## Zero-arity lambda shorthand (#393)

```atto
const v = -> "foo";
const ((). -> String) typed = -> "foo";
defer(-> { stdio.println("foo"); });
defer(-> stdio.println("foo"));
defer(|| { stdio.println("foo"); });
defer({ -> stdio.println("foo"); });
scheduler.enqueue(-> process_task());
button.on_click(-> close_window());
```

Each spelling constructs a closure without invoking its body. An expression
body returns its inferred result on invocation; a braced body follows existing
explicit-return and void-fallthrough rules. No expected type is required to infer
the empty parameter list or the type of a statically typed expression such as
the string literal above. `v()` is valid; `v(())` and `v(1)` are arity errors.
No implicit `it` is introduced. The grouped explicit type is preferred in
declarations; grouping does not add a tuple layer or change the callable type.
Existing const-admission rules continue to apply; runtime captures are not
implicitly compile-time constants.

Recognize the shorthand only at an expression start: a leading slim arrow, a
double pipe immediately followed by a block (ignoring trivia), or an opening
brace whose first nontrivia token is a slim arrow. An infix arrow still obeys
the Entry/arm grammar, and infix `||` remains boolean OR. Ordinary braces,
empty tuples, grouped callable types and match/switch arm delimiters retain
their existing interpretations. Preserve ordinary lambda body precedence and
argument delimiters. Do not admit `|| expression` or parameterized arrow omission.
Normalize these heads to the same empty-parameter closure AST and typed HIR;
capture, effect, lifetime, destruction and strict full-AOT rules are unchanged.
The formatter must preserve each admitted spelling and be idempotent.

## Explicit result annotations and imperative bodies

The following target forms extend the zero-arity shorthand without changing
the semantics of ordinary expressions or imperative constructs:

```atto
const a = -> <int> 42;
const b = -> int { return 42; };
const c = -> <int> { return 42; };
const d = |int x| -> <int> x + 1;
```

After a lambda arrow, an initial `<T>` declares its result type, not a cast.
This is the preferred uniform explicit annotation for expression, braced and
imperative bodies. A type immediately followed by a brace remains the legacy
typed-block spelling, including for the zero-arity prefix arrow. The parenthesized spelling `-> (T) body` is equally admitted for zero-arity
and parameterized lambdas. All five explicit styles are supported, not deprecated:

```atto
const a = |int x| : int -> x + 1;
const b = |int x| => int -> x + 1;
const c = |int x| -> <int> x + 1;
const d = |int x| -> (int) x + 1;
const e = |int x| -> int { return x + 1; };
const f = -> (int) 42;
const g = -> (int) { return 42; };
```

A parenthesized annotation is selected when the matching `)` is followed by
an unambiguous body start: a block, a recognized imperative body, or a new
expression operand that cannot continue the grouped expression. Preserve
existing postfix calls/index/member access, infix operators, arm delimiters,
and implicit statement boundaries. For example `-> (x + y)`,
`-> (factory)(42)`, `-> (x) + 1`, and `-> (items)[0]` remain inferred expressions.
Use `<T>` when a body starts with a token that could continue a grouped value
(such as `(`, `[` or unary `-`), or where an implicit statement boundary
would otherwise intervene. Once the annotation production is selected, parse
its contents as a type, and diagnose malformed types rather than silently
falling back. No capitalization or symbol-table heuristic may select a parse.
The annotation constrains the entire body, not its first operand. Preserve
each annotation style in formatting; only normalize semantically equivalent
forms after parsing.

```atto
xyz(-> <int> match value over
    on 1 -> 10
    on _ -> 20
end);
xyz(-> <void> do match value over
    on 1 -> { stdio.println("one"); }
    on _ -> { stdio.println("other"); }
end);
```

An imperative `do match`, `do switch` or `do if` is a statement body,
not a value expression. Both `-> <T> do ...` and `-> (T) do ...` declare
the enclosing lambda result; they do not cast the imperative construct.
An inferred `-> do ...` uses the same statement-body rules. Preserve all
existing arm-local versus callable-return targets. A nonvoid lambda requires
a proven callable-return path on every normally completing path; a value
returned from an arm is not automatically a lambda return. Divergent paths
need no invented result. In particular a bare imperative construct that
can fall through cannot satisfy a nonvoid annotation. Explicitly typed
expression bodies use ordinary assignability and contextual inference,
not unchecked casts or implicit narrowing. Task expressions return the
actual Task carrier, not an implicitly awaited payload.

Angle-bracket parsing operates in the type grammar, including nested generic
closers and dotted callable types; it must not absorb an enclosing call
separator, infix comparison, Entry arrow, or match-arm delimiter. Reject
missing type/body/closing delimiter and incompatible annotations. Preserve
all approved spellings and source mappings on formatting. All forms normalize
to the existing typed closure representation with the same effects, ownership,
capture lifetime and strict AOT allocation rules. Backend admission is gated
on real compiler and guest tests.


## December 2 owner-directed result-clause extension (implementation target)

Preserve all five result spellings above, including bare `=> T` and grouped
post-arrow `(T)`. Add grouped pre-arrow clauses `(=> T)` and `(: T)`
for pipe-delimited lambdas and value-producing match/select arms. Add
postfix static result ascription `as <T>` for complete expression bodies
and braced value bodies.

```atto
const a = |int x| (=> int) -> x + 1;
const b = |int x| (: int) -> x + 1;
const c = |int x| -> x + 1 as <int>;
const d = |int x| -> [x, x * 2] as <List<int>>;
const e = || (: int) -> { return 42; };
const f = || (=> int) -> 42;
```

```atto
fnc foo(x: string): int {
    return match x over
        on "foo" (: int) -> 3,
        on "bar" -> <int> 4,
        on "baz" -> 5 as <int>,
        on "quux" (=> int) -> 6,
        on _ as y -> Integer.parse(y);
}
```

The same result clauses apply after a complete value select arm head and
after a complete pattern, binding and optional guard. The slim arrow
introduces the executable body; the fat arrow inside a grouped clause
introduces a type. The annotation never changes arbitration, evaluation
order, guard binding scope, or the number of evaluated arms. Existing
dispatch delimiters and Future-first select carrier rules remain in force.
The arm's result is the payload of a value dispatch, not an implicit await.
Procedural do match/do select keep their callable-return targets; this
amendment does not grant value-producing semantics to procedural arms.

```ebnf
grouped_result_clause = "(", (":" | "=>"), result_type, ")" ;
postfix_result_ascription = "as", "<", result_type, ">" ;
(* Extend an existing lambda or value-arm head, not the pattern grammar. *)
(* A postfix result ascription at the body boundary constrains the complete body. *)
```

At the end of a lambda/arm head, recognize the distinct prefixes `(:` and
`(=>` only in the appropriate signature context. A selected clause must
parse a complete type and closing parenthesis, then the body arrow.
Do not steal record literals, `(:v)` record spread, map Entry arrows,
pattern type/binding syntax or grouped guard expressions. A guard's postfix
continuations retain their normal meaning. Parse nested generic closers
in type context. Preserve pre-existing explicit and shorthand lambda heads:
unmarked parameterized anonymous heads still require pipes. The separate
[explicit fnc callable bodies contract](explicit-fnc-callable-bodies-v1.md)
admits parenthesized heads only after an explicit fnc token or fnc name =;
other brainstormed prefix forms are not admitted here.

A trailing `as <T>` at the body boundary is static ascription, not an
unchecked cast. It constrains the full body (e.g. `x + 1 as <int>`),
with tighter arithmetic binding and explicit grouping for a subexpression.
Do not consume an enclosing arm comma, end marker, argument delimiter or
pipeline continuation. A braced value body can be followed by the ascription;
its reachable value returns must conform. Explicit head/leading result
annotations and a top-level trailing result annotation may not be duplicated;
a nested expression ascription remains a distinct expression operation.
Use existing assignability and contextual inference; no implicit narrowing,
cast, allocation, or evaluation is introduced by an annotation. A nonvoid
braced body must return on every normally completing path; void paths,
divergence and lexical return targets retain the existing rules.

Normalize equivalent result clauses to the same checked type/HIR and ABI
without erasing source spelling or spans needed by formatter and diagnostics.
Value arms need not materialize a closure. Preserve borrow/ownership,
effects, suspension, constexpr admission, AOT and zero-GC-capable execution.
Test equivalent result types, behavior and diagnostics across all Tier-1
backends; negative tests cover malformed clauses, mismatch, duplicate
result annotations, nonvoid fallthrough, nested generics and boundary
ambiguity. Formatter must preserve every admitted spelling and reach a
fixed point. All new forms remain TARGET_NOT_EXECUTED until actual exact-tree
compiler and guest receipts exist.

### December 2 owner-approved leading lambda result forms

Both forms below are required language syntax targets (not proposals):

```atto
const f = <int> |int x| -> x * 2;
const g = int • |int x| -> x * 2;
```

```ebnf
leading_result_lambda = ("<", result_type, ">" | result_type, "•"), pipe_head, "->", lambda_body ;
```

The result type precedes the entire pipe-delimited lambda head. `•` is U+2022 BULLET, not a multiplication operator or middle dot. Recognize these productions only in expression-start context with a complete type and pipe head, using bounded syntactic lookahead rather than capitalization or symbol-table guesses. Once a prefix production is selected, malformed parameters, missing body arrow or invalid types must fail; do not silently reinterpret them. Existing comparison, infix pipe/OR, declaration and stream/move productions retain their meaning. Qualified and nested generic result types use the ordinary type grammar. The annotation statically constrains every reachable result, including expression and braced bodies; duplicates on the same lambda are rejected. The prefix is not a cast, does not change arity, capture, effects, ownership, const admission or ABI, and introduces no allocation. Preserve source spelling in the formatter. The left-arrow prefix remains a proposal; this approval does not relax the mandatory pipe head. Require paired positive/negative compiler controls and exact-tree guest receipts before claiming backend support. TARGET_NOT_EXECUTED.


### Leading result annotation versus parenthesized conversion (December 3 proposal)

The approved leading result forms remain unchanged. Reserve an independently
reviewed grammar boundary for a possible prefix conversion of a whole value:

```atto
const f = <int> |int x| -> x * 2;       // declared result int
const g = int • |int x| -> x * 2;       // declared result int
const h = <(int) => int> (|int x| -> x * 2); // proposed whole-value conversion
const bad = <int> (|int x| -> x * 2);   // proposed incompatible conversion
```

At expression start, after a complete angle-delimited type, the immediate
pipe opener selects the existing leading-result production. A parenthesized
operand is a different syntactic category, reserved for a prospective
whole-expression conversion. Do not strip grouping and reinterpret it as a
result annotation. Neither alternative may relax mandatory parameter pipes.
A result annotation constrains the lambda body's result; a whole-value
conversion targets the callable value and uses independently defined
conversion/assignability rules. No unchecked cast, implicit thunk,
arity adapter, effects erasure, ownership transfer, allocation, or
numeric narrowing is implied. The conversion's operand is evaluated once.

```ebnf
(* Proposed only; not part of the required compiler acceptance grammar. *)
prefix_conversion = "<", type, ">", "(", expression, ")" ;
```

The canonical signature candidate is `(int) => int`. The two proposed
return-first aliases `Fnc<int,(int).>` and `Fnc<int,(int)>` require separate
grammar and compatibility review, especially against existing Fnc generic
ordering and tuple/group syntax. Neither is declared equivalent yet.
The presence of a callable type inside angle brackets alone does not select
conversion: `<(int) => int> |int x| -> |int y| -> x + y` declares a callable
result on the outer lambda. A conversion wrapping an independently annotated
lambda has two distinct nodes, not duplicate result annotations.

Conformance must separate parse classification, static rejection of an
incompatible target, successful compatible conversion, guest behavior,
and effects/ownership/AOT correspondence. The new registry rows are proposals,
not backend qualification or permission to add a general conversion feature.
No new cast execution is claimed. The approved leading forms have a focused
Java implementation receipt at
https://github.com/fiducia-cloud/fiducia-e2e/actions/runs/47136279028/job/144359144678
(Java #2547, 24 JUnit passed); this is not evidence for the cast proposal.

### Executed Java implementation profile (December 3)

The prototype implements the parenthesized conversion production using an
independent static callable conversion node/mode. This is evidence for a
closed implementation profile, not blanket admission of the proposed
general conversion grammar. It accepts a fresh explicitly typed lambda
with a resolved exact scalar callable signature, including zero or multiple
parameters. Target scalar spellings are int, bool, string and void,
subject to the usual type validity rules. The checker compares resolved
parameter/result contracts, mutability, async and effects metadata, and
requires exact parameter source types and matching explicit result
annotations. Unresolved contracts, scalar targets, incompatible signatures
and unsupported operand shapes fail closed. It is not a runtime callable
type test; existing checked/optional runtime-reifiable casts are unchanged.
The evaluator returns the evaluated callable value rather than creating an
adapter. Capability admission validates the target, callable types and
entire fresh lambda under the existing policy.

Exact Java receipt: 1a266a790756de671c2a6b5f0f428871f00be0bc,
tree d1c515341ccf9d4bea7c6c8aaa40a3250c9ed6ab,
79 JUnit tests in 15 suites, zero errors/failures/skips, four finite
reference models and three SMT models (29 expected outcomes).
https://github.com/fiducia-cloud/fiducia-e2e/actions/runs/47143519960/job/144385166072
This is a historical exact-tree receipt; #2576 remains subject to
current-main qualification and review. Actual guest tests exercise
fresh-lambda conversion and paired capability controls. The abstract
identity/evaluation reference is not a proof of actual factory invocation
counts or full compiler refinement. General factory/variable operands,
numeric width provenance beyond the tested slice, effect and lifetime
correspondence, AOT, zero-GC and backend parity remain separate gates.

The existing Java `Ast.TypeRef.functionType` stores parameter types followed
by the result. Consequently a bare reordering of existing `Fnc<...>`
arguments would be incompatible. The two return-first, tuple-like spellings
must be separately disambiguated and tested; neither is admitted by this
receipt. The signature spelling `(int) => int` is the tested conversion
target. When an angle prefix directly follows a lambda body arrow, the
existing post-arrow result annotation context must remain distinct from
a grouped whole-value conversion; explicit grouping of the complete
conversion expression is the conservative boundary until covered by
paired grammar tests.

### Callable signature spelling: compatibility decision under review

The existing comma form is parameter-first/result-last. In particular,
`Fnc<int, (string)>` means `(int) => string`, because parentheses around a
single type are grouping, not a parameter-list marker. The existing
`Fnc<int, (string, bool)>` represents a single int parameter returning a
tuple. Reinterpreting either undotted form as return-first would change
existing source semantics. Preserve both meanings. The existing signature
in generics `Fnc<int(string)>` already means `(string) => int`.

The explicit dotted list is a separately reviewable candidate:
`Fnc<R, (P1, P2).>` normalizes to `(P1, P2) => R` and to the existing
parameter-first internal signature. Empty and singleton lists have arity
zero and one respectively. The dot must be after the complete balanced
parameter list, not inside a nested signature. A dot followed by an arrow
belongs to the existing callable-arrow type grammar. The alias must not
change the type-checker, ownership, effect or runtime contract, or confer
admission of a previously unsupported operand. Require heterogeneous
parameter/result tests, tuple-result legacy controls, nested-signature
controls, malformed suffix rejection and actual guest execution.

Java candidate #2600 (https://github.com/atto-lang/atto-source.java/pull/2600)
implements this parser proposal on top of merged #2576. The first carrier
attempt stopped at a stale file hash before Maven: NOT_EXECUTED, not a
compiler failure. Corrected candidate f615cbe2932fd051920b8c715f6f7aaf34bacd46
is being qualified; no admission or successful alias execution is claimed.

### Next callable conversion profile: provenance before widening

A resolved Function type alone cannot prove exact source numeric widths:
the existing Java primitive representation erases distinctions such as
i8 and int. For a named operand require a binding-identity-scoped witness
from a checked initializer, preserving the actual source parameter/result
signature rather than trusting a widened declared type. Shadowing,
reassignment, uncertain inference, generic substitution, borrowed or moved
values and effects must remain rejected unless independently proven.
For direct factories require checked callee identity and source result
signature; evaluate once under the existing capability and ownership
checks. A syntactic callable type match is insufficient. Add negative
controls for erased-width mismatch, shadowing and lost ownership before
enabling these profiles. This is an implementation requirement, not
admission of arbitrary callable operands.

### Remaining shared-chat syntax candidates (not admitted by this amendment)

Source discussion: https://chatgpt.com/share/6b10b290-a214-83e8-9a05-7466ad9c4573 (2026-12-02). The following spellings are explicitly tracked for grammar review, not silently enabled by the grouped-clause extension:

| Candidate | Example | Admission boundary |
| --- | --- | --- |
| Parenthesized named result | `fnc double(int x) (: int) { return x * 2; }` | Named callable header; also `(=> int)`; preserves mandatory result including void/infer. |
| Whole value match result | `match x over (: int) ... end` | Alternative `match x (=> int) over ... end`; constrain all value arms, not subject. |
| Whole value select result | `select (: int) over ... end` | Result payload only; existing select carrier, readiness and return scope remain unchanged. |
| Unmarked parenthesized lambda parameters | `(int x) (: int) -> x * 2` | Not admitted; explicit fnc-marked colon heads are separately admitted by the [explicit fnc contract](explicit-fnc-callable-bodies-v1.md). |
| Left-arrow prefix return type | `int <- [pipe head] -> body` | Stream/declaration ambiguity; still a separate proposal. |
| Pre-arrow angle and arm colon/prefix | `on pattern <int> -> value`, `on pattern: int -> value` | Must not alter typed patterns, bindings or guards. |

Use the established named-callable `-> T`, lambda `=> T ->`, and dispatch `<ret=T>` preferences until a separate formatter policy is accepted. No syntactic spelling creates a distinct overload or callable ABI. An outer dispatch result constraint and a local arm annotation have different scopes and may agree; they are not duplicate annotations on the same node. Contradictions must fail statically. Keep an explicitly grouped inner ascription such as `(x as <int>) + 1` separate from a trailing body annotation. Do not infer a cast or narrow an existing aggregate merely from its annotation.

Required ambiguity witnesses include `(:)`, `(:v)`, `(.)`, `(||)`, `||` as boolean OR, `(factory)(42)`, `(items)[0]`, `a < b`, nested generic closers, and a record/tuple pattern followed by a guard and a grouped result clause. A malformed grouped result clause may not backtrack into an ordinary expression after its signature production is selected. Named or whole-dispatch proposals remain separately gated and must not be counted as passing the admitted subset.

## Accepted forms

```atto
.map(|n| -> n * 2)                        // inferred, expression body
.map(|n| : int -> n * 2)                  // explicit, expression body
.map(|n| -> return n * 2;)               // inferred, statement body
.map(|n| : int -> return n * 2;)         // explicit, statement body
.map(|n| -> int { return n * 2; })       // original braced form
.map(|n| => int -> return n * 2;)        // canonical annotation; statement body remains separately admitted
```

A braceless `return` statement requires its semicolon **inside** an enclosing
call before the closing `)`. Expression bodies implicitly return their
value and do not need an interior semicolon. Multiple statements use braces.

## Equivalent typed-parameter and void-return forms (accepted target)

The following four **local** declarations have the same two ordered formal
parameters and the same `void` return result. A trailing declaration semicolon
is accepted; a newline or a closing block delimiter may also terminate the
binding under the ordinary statement-boundary rules.

```atto
val v = |int foo, string x| -> {
    return;
};

val v = |foo: int, x: string| -> {
    return;
}

val v = |foo: int, x: string| -> void {
    return;
}

val v = |foo: int, x: string| : void -> {
    return;
}
```

These are **alternative declarations** of `v`, not four declarations to place
in one scope together. `int foo` and `foo: int` are interchangeable typed
parameter spellings and may be mixed in one parameter list. Parameter order,
name, type, mutability, capture/effect permissions and call ABI are unchanged.
The first two forms infer `void` from a body whose reachable returns are all
bare `return;` (or normal `void` fallthrough). The latter two explicitly
annotate `void`. The `-> void {` form is recognized as a result annotation
**only when the type is immediately followed by a braced body**, not an
expression returning a variable named `void`. The `: void ->` form is a compatibility spelling for a braced statement body. Preserve the author’s body kind and only normalize provably equivalent signatures. Typed inline expression bodies prefer `=> T ->`; see [chapter 03](../spec/03-functions-and-effects.md#lambda-bodies-explicit-results-and-comma-sequencing).

Local `val v` is a fixed runtime binding. A typed `const` initializer requires compile-time proof under [chapter 27](../spec/27-implicit-const-and-const-mut.md); this grammar does not authorize runtime const fallback. This **grammar contract is not a
claim** that every backend currently supports first-class closure storage,
escaping captures, or a file-scope `const v` declaration. Static callable
module declarations and their permitted initializers remain subject to the
separate module-constant/callable rules; implementations must report
unsupported semantic profiles instead of silently miscompiling the lambda.

## Grammar

```ebnf
lambda            = "|", [parameters], "|", [":", result_type], "->", lambda_body
                  | "|", [parameters], "|", "->", result_type, block
                  | "|", [parameters], "|", "=>", result_type, "->", lambda_body
                  | leading_result_lambda
                  | "->", expression
                  | "->", block
                  | "->", result_type, block
                  | [pipe_head], "->", "<", result_type, ">", annotated_body
                  | [pipe_head], "->", "(", result_type, ")", annotated_body (* unambiguous body start *)
                  | [pipe_head], "->", imperative_body
                  | "||", block
                  | "{", "->", {statement}, "}" ;
pipe_head         = "|", [parameters], "|" ;
annotated_body    = expression | block | imperative_body ;
imperative_body   = do_match_statement | do_switch_statement | do_if_statement ;
parameters        = parameter, {",", parameter} ;
parameter         = identifier | type_reference, identifier | identifier, ":", type_reference ;
result_type       = type_reference ;
lambda_body       = expression | "return", [expression], ";" | block ;
block             = "{", {statement}, "}" ;
```

The parameter delimiters and expression-start zero-arity productions distinguish
lambdas from infix operators; parsing does not depend on type name capitalization
or symbol-table lookups. Qualified and nested generic
return types are admitted syntactically. For inline expression bodies, a formatter prefers `=> T ->` under #172; preserve braced/statement bodies and inferred annotations. The candidate comma-body grammar is separately profile-gated.

## Typing and safety contracts

- Return type inference uses the typed body and any surrounding expected callable
  signature, never an unbound arbitrary runtime value. A zero-arity expression
  body with a determined static type requires no expected callable signature.
- An explicit return annotation is checked against all return paths, including
  implicit expression returns. Conflicting returns are compile-time errors.
- Parameters are scoped to the lambda. Repeated parameter names are errors. The
  parser must reject ill-typed or malformed formal annotations (including
  `void foo` and `foo: void`) before lowering, regardless of spelling.
- A bare `return;` indicates a `void` path; if every reachable return is
  bare or a permitted `void` fallthrough, the inferred result is `void`.
  Reject a valued `return expression;` in a `void` lambda and reject a
  bare return where a non-`void` signature is required.
- Both `-> void {` and `: void -> {` preserve a braced statement body.
  Reject missing braces after the legacy `-> Type` suffix and missing
  slim arrows after colon-annotated returns.
- Capture/borrow lifetime and actor isolation checks apply before lowering a
  lambda across actor, worker, or asynchronous boundaries.
- Callback evaluation is once per invocation; no eager evaluation of lambda
  bodies while building the Rx pipeline.
- The parser must not reinterpret malformed lambda signatures as bitwise OR
  or partially accept a missing statement semicolon.

## Current compiler availability

`atto-source.rs` has active draft work for typed parameters and bounded static
callable lowering; see compiler PRs #298 and #300. A parsed lambda is **not**
necessarily an executable first-class value. Full closure storage, capture,
actor-safe ownership, file-scope initializers and independent guest runs in
Java, LLVM, .NET, Wasm, Forge, JS and Cranelift require separate verification.
Do not mark any backend passed without exact-head compiler and guest receipts.
