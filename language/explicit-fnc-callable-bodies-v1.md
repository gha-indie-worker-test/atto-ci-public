# Explicit fnc callable bodies and static bindings v1

Status: **owner-approved syntax target (2026-12-14); compiler/guest NOT_EXECUTED**. This is a narrow extension to [callable body styles](callable-body-styles-v1.md), [lambda return types](lambda-return-types-v1.md), and [named function expressions](named-recursive-fnc-expression-v1.md). The four examples are alternatives, not declarations to install together.

```atto
pub static fnc html(borrow! Html child): Html -> Html.wrap("html", borrow! child);
pub static fnc html = |borrow! Html child|: Html -> Html.wrap("html", borrow! child);
pub static html = fnc(borrow! Html child): Html -> Html.wrap("html", borrow! child);
pub static fnc html = (borrow! Html child): Html -> Html.wrap("html", borrow! child);
```

The first is an ordinary named static function declaration; the remaining three are immutable, statically typed callable bindings. They share invocation syntax, including `Html.html(borrow! child)`. The binding forms do not create overload sets, hidden mutable fields, or receiver authority. A declaration and a binding cannot coexist with conflicting member identity. Existing callable references, visibility, static initialization, namespace lookup, generic declarations and overload rules are unchanged. No implicit recursion is granted to a binding initializer; use existing explicitly named recursive fnc expression semantics for recursion.

## Contextual grammar

```ebnf
named_inline = modifiers "fnc" name "(" parameters ")" ":" type "->" expr ";" ;
fnc_binding = modifiers "fnc" name "=" (pipe_lambda | marked_paren_head) ";" ;
static_expr_binding = visibility "static" name "=" anonymous_fnc ";" ;
anonymous_fnc = "fnc" marked_paren_head ;
marked_paren_head = "(" parameters ")" ":" type "->" expr ;
```

This delta concerns expression bodies only and does not remove any existing admitted body styles. Parameter lists use the existing checked callable parameter grammar, including zero arguments, ownership and nested types. The existing typed pipe lambda supports both colon and fat-arrow annotations. Explicit fnc heads require a result annotation (concrete type or existing explicit infer where statically resolvable); no omitted result is introduced. The two parenthesized forms share identical parameter and result checking. The static binding production applies only where an immutable static member is legal; explicit fnc bindings and anonymous fnc expressions may occur in other existing legal binding/expression scopes without inventing modifier combinations.

Select a parenthesized callable parameter head only after an explicit anonymous `fnc` token or a declaration prefix `fnc identifier =`. Parse tokens and balanced type/parameter productions; never rewrite strings or use capitalization/name lookup. Once committed, malformed heads fail closed. Bare `(int x): int -> x` and `static f = (int x): int -> x;` remain invalid; ordinary grouping, tuple expressions, calls, named argument syntax and pattern binders remain unchanged. The paired-pipe requirement for pipe-style anonymous functions is unchanged; this amendment is not permission for unmarked arrow-only lambdas. Preserve source spelling in formatting and diagnostics, including parameter ownership marks, result separators and semicolon. No accidental consumption of subsequent declarations.

## Semantic and AOT gates

- Normalize a named expression body to the existing checked return/body IR (evaluate once); normalize the three bindings to the existing typed callable-value IR with identical capture and call plans. Binding initialization is not body invocation. Do not conflate the declaration and binding categories.
- All parameters, result, borrow provenance, effects, evaluation order, exceptional cleanup, suspension and cancellation are checked exactly as in the corresponding existing callable form. Reject escaping borrowed values and illegal static captures; no implicit take, mutable loan or lifetime extension. Existing no-implicit-receiver rules apply.
- For the capture-free static HTML examples, the target permits direct AOT code-symbol lowering with no heap closure, initialization-time body evaluation or extra dispatch. First-class references still preserve observable identity and ABI; do not claim identical symbol addresses or machine code as a language guarantee.
- Preserve the HTML trust boundary: only fixed tag literals enter the private wrapper, public text remains escaped, borrowed child remains valid, no raw-markup constructor or public wrap.
- Require real compiled guests per backend, paired rejected sources (no runnable artifact; targeted diagnostic), format/parse/format, full-width result/HTML byte oracle and allocation instrumentation where claiming zero allocations. HDL/realtime profiles may reject unsupported semantics, not silently miscompile. Reference models are not compiler evidence.

See [target vectors](../conformance/explicit-fnc-callable-bodies-v1.json) and the bounded reference check. All backend cells remain NOT_EXECUTED until pinned guest receipts.
