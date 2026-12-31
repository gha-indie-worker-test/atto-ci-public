# 01 — Source Files, Lexical Syntax and Declarations

**Status: DRAFT; TARGET semantics unless specifically marked.**

## Source grammar baseline

AttoLang uses UTF-8 source files with extension `.atto`. The legacy source extension is admitted only by an explicitly declared compatibility profile (see [language](language.md)). Identifiers and keywords are case-sensitive. Function/method names are `snake_case`. Comments may use `//`; exact comment and string escape grammar is subject to a synchronized lexer/formatter test suite. Semicolons can often be omitted; the parser must not insert them in a way that changes a program's meaning. Braces and `as ... end` are context-specific forms, not interchangeable everywhere.

**Statement termination is not yet specified (S-42).** The examples in this specification omit semicolons on every line, but the rule above cannot be tested as written. A conforming grammar MUST state exactly which line breaks end a statement, including lines that begin with `|>`, `.`, `-`, `+`, `(` or `[`. Until it does, a compiler MUST reject a line break whose meaning it cannot classify instead of guessing.

Only listed compound keywords accept an ASCII U+002D hyphen: `critical-read`, `critical-write` and the reserved `transform-pipe` (reserved, with semantics still PROPOSED; no chapter defines it yet). Ordinary `a-b` is subtraction, never a hyphenated identifier. Unicode dash characters are not equivalent to `-`.

A reserved word MAY appear as a member name **immediately after `.`** in a qualified access, where it cannot begin an expression (for example `Actor.pipe(...)`). It is never accepted as a free identifier, binding or declaration name (S-43).

## Top-level declarations

```atto
define pub module math as
  pub fnc add(int left, int right) -> int ::
    return left + right
  end
end

define class Point as
  int x: 0
  int y: 0

  translate(int dx, int dy) -> Point ::
    return Point(self.x + dx, self.y + dy)
  end
end

define actor Worker as
  receive(ActorMail<Message> message) -> void ::
    rt cooperate
  end
end
```

The samples use one of several valid function forms: `: T` and `-> T` are both return spellings, `::` is optional, and a body uses braces or closes with `end`. See [function forms](16-lexical-and-grammar-reference.md#function-forms). Compilers do not accept all of these yet. A formatter must preserve meaning and must not "upgrade" unlowered syntax into executable claims.

- Free-standing functions use `fnc`; an instance method ordinarily omits `fnc` and has implicit `self`. Legacy instance `fnc` may be accepted and formatted to the bare method.
- Public declarations use `pub` in positions admitted by the grammar; canonical module spelling is `define pub module`. Module members are private unless exported.
- Classes are nominal. Class nesting inside classes is not permitted; constructors use an explicit `constructor(...)` declaration rather than a Java-style class-name constructor. Whether a class with no declared constructor gets an implicit field-order constructor (as `Point(...)` above and `Increment(1)` in chapter 05 assume) is PROPOSED (S-47); until settled, a compiler MUST reject a construction call that matches no declared constructor rather than synthesize one silently.
- Actor declarations use `define actor Name as ... end`. Actors are specialized classes, not synonyms for threads, services or regular classes.
- `define supervisor Name as ... end` declares a distinct runtime-owned nominal supervisor (TARGET), not a class or actor. Supervisor **instances** may supervise instances of other supervisors; declarations are not lexically nested. See [supervisor hierarchy](13-supervisor-hierarchies.md).
- `define macro` is an intended compile-time feature; expansion timing, hygiene, capabilities and backend admission remain PROPOSED rather than assumed.

**Target initialization rule:** [chapter 27](27-implicit-const-and-const-mut.md) defines `T x = e` as a compile-time typed local constant; explicit `val`/`let` permit runtime initializers. [Chapter 28](28-explicit-initialization-no-implicit-defaults.md) requires an explicit initializer for every local and proved complete construction before object publication. Neither changes implicit `val` ordinary class-field binding rules.

## Bindings and fields

`val` declares an immutable binding, `let` a mutable binding, and `const` requires a compile-time constant. A `final` class field is single-assignment; a compile-time constant final initializer can be canonicalized from `final const` to `final` when proven constant. Unqualified ordinary class fields default to **`val`**, independent of type. Explicit `let` permits rebinding, and `mut` independently requests referent-write authority. Historical implicit-`let` is migration-only.

```atto
val answer = 42
let counter = 0
const max_retries = 3

define class Session as
  int id: 7             // implicit val: fixed binding
  let int attempts: 0   // explicitly mutable field
  final int epoch: 1    // assigned exactly once
end
```

A local binding and class field are distinct syntactic contexts. No implicit assignment is allowed in a condition: `if x = y then` must be rejected; use `eq` or `==` where admitted for comparison (whether both spellings survive, and whether they differ, is S-56).

**Parameters accept both orders** (owner decision, 2026-12-26): type first (`int left`, `Failure f`) and name first (`left: int`, `f: Failure`). The two forms mean the same thing, may be mixed in one parameter list, and every compiler MUST accept both; see [chapter 27](27-optional-and-named-arguments.md) for optional and default forms. In a declaration, `name: Type` gives a parameter its type. In a call's argument list, a `:` after a name is a value label ([chapter 03](03-functions-and-effects.md)). Typed locals are written both ways in this specification (`let Task<int> work = ...` in chapter 06, `val box: Box<...>` in chapter 02); which order is canonical for locals is S-46.

**Redeclaration:** declaring a second `val`, `let` or `const` with the same name in the **same** scope is a compile error. Shadowing in an inner scope is PROPOSED (S-48); until settled, compilers MUST reject it rather than pick a rule.

## Control flow

```atto
do if ready then
  consume()
else
  retry()
fi

do if load_optional() as const item then
  use(item)
fi

while should_continue() do
  rt cooperate
done
```

Both `ifnot` and `unless` negate the **first** boolean condition and evaluate it exactly once. They follow the same expression-versus-statement distinction as `if`: a value form has **mandatory** `else` and `fi` with compatible arm types; a `do ifnot/unless ... then` statement has **optional** `else` and closes with `fi`; a braced imperative form has optional `else` and **no `fi`**. The resulting `elif` conditions, if any, are not implicitly negated. Neither keyword supports postfix `unless`. Refutable pattern heads and conditional `as let` bindings in the negated head remain rejected until sound narrowing is implemented. See [the semantic contract](../contracts/ifnot-unless-v1.json) and [conditional-expression grammar PR #183](https://github.com/atto-lang/atto-spec/pull/183).

```atto
do ifnot ready then
  start_worker();
else
  notify_ready();
fi

unless should_stop {
  process_next();
}

val int selected = unless ready then 5 else 6 fi;
```

Canonical keyword-delimited statement conditionals require `do`; historical bare statement `if` is migration-only. Value conditionals require `else` and a compatible result, and brace statements require no `fi`. See [the base conditional target](27-value-conditionals-and-do-if.md) and [the separately gated v2 arm blocks](27-conditional-expression-modes.md). Preserve positive presence-binding semantics and all guard rules.

The **target** early-exit syntax admits both `guard condition { terminal_failure_path }` and `guard condition else terminal_failure_path end`. The guard condition expresses what must hold to continue; a failing condition runs the failure path, which MUST leave the guard on every possible path: with a return from the enclosing function (`return value` or `return;` for void; verified lexical `^` is equivalent), or with `break` or `continue` acting on a loop that encloses the guard. `throw`, `raise` and `panic` cannot discharge this requirement. The two forms must lower identically, and the formatter preserves the authored block style. A comma-separated guard list checks each clause once, left to right. The brace form has no owned `else`; the keyword form owns `else ... end`, never `fi`. `guard name is Some` is the proposed explicit `Option<T>` presence narrowing without `name = name`, but this payload variant requires ownership-proof-backed compiler implementation before admission; see [guard contract](29-guard.md).

An `if expression as const/let name` binding tests **presence**, not truthiness. Contextual `const` binds the runtime value immutably, without a compile-time evaluation requirement; `let` permits rebinding within ordinary ownership rules. `final` is not a conditional-binding keyword. In this position `const` means an immutable **runtime** binding (the same rights as `val`); it does **not** require a compile-time constant, unlike a statement-level `const` declaration. Whether to respell it `as val` is S-44.

`as` has several roles, chosen by the token that follows it:

| Context | Form | Meaning |
| --- | --- | --- |
| After a declaration header | `define ... as` | Opens a declaration body |
| In a condition, followed by `const` or `let` | `if e as const name then` | Presence binding |
| In a `select`/`readch` arm, followed by an identifier and `->` | `readch ch as value -> ...` | Arm binding |
| Followed by a type (optionally `as?`) | `e as T`, `e as? T` | Checked cast ([chapter 02](02-types-and-patterns.md)) |

Any other token after `as` is a syntax error.

`match ... over ... end`, `do match ... over ... end`, `switch` and `select` are distinct constructs. Every `match ... over` arm requires contextual `on`, including `on Ok(ack)`, `on Err(err)` and `on _`; bare patterns, `else`, `default` and `on default` are invalid match arms. `default` belongs to `switch`. An expression-form `return match ...` must infer its enclosing return type where admitted. Typed variants such as `match<int>` and `select<int>` constrain arm results. Duplicate and unreachable arms should be compile errors; exhaustive/disjoint-vs-priority matching is still subject to [open questions](12-open-questions.md).

A value `match` yields its selected arm's value. Inside a block arm, `return value;` or `^ value;` targets the arm join, not the enclosing callable. Only an explicit outer `return match ... end;` or `^ match ... end;` returns from the enclosing callable. `do match` and `do switch` are imperative: normal arm fallthrough continues after the construct; an explicit `return` or `^` transfers to the enclosing callable in an ordinary callable body, with the callable's result type and cleanup rules. No implicit arm-local void return or discarded non-void return is permitted. See the December 1 amendment for nested value boundaries. Under the December 14 select amendment, `do select` is supervised non-suspending work and cannot transfer to the initiating callable; `select<T>` yields Future<T>, explicit await waits, and `nb select` / `nb-select` are retired. Evaluate the subject once, try patterns in source order, bind before evaluating `when`, continue after a false guard, and require unguarded exhaustive coverage for value matches. Reject unreachable arms. See [the December 1 amended decision](../language/cross-backend-semantics-reconciliation-v1.md#control-flow).

## Call syntax and operators

The target Boolean forms are `&&`, `||` and `Xor(bool,bool)` with strict bool typing; `^^` is integer XOR. See [Boolean contract](../docs/CANONICAL_BOOLEAN_OPERATORS_V1.md) and [source fixture registry](../contracts/logical-punctuation-v1/contract.json). Historical word/comma/pipe operators are not canonical; effect-preserving migration is required.

Arithmetic, checked comparison, assignment, function call, lambdas and generic arguments have distinct grammar slots. `|>` is the *value/function* pipeline operator. The keyword `pipe` is reserved for actor pipeline connections; neither is a synonym for bitwise `|`. The staged [bang-suffixed alias contract](../language/bang-pipeline-and-stop-aliases-v1.md) defines `pipe!`/`rpipe!` as context-checked semantic aliases of `pipe`/`rpipe`, without changing direction, and `stop!` as the only spelling of the graceful stop operation. Bare `stop` is an ordinary identifier; `rpipe` itself is pending the directional pipeline proposal. `?` has context-dependent uses (optional type, parameter omission, postfix propagation, and ternary form) and must not be parsed with a global text replacement. The grammar MUST settle each use with bounded lookahead:

- In a type position, `T?` is `Option<T>`.
- In a parameter declaration, a `?` directly after the parameter name marks an omittable slot (`T name?`).
- In an expression, a `?` directly followed by a token that can start an expression begins a ternary only if a matching `:` follows at the same nesting depth; otherwise it is postfix propagation.
- Inside a call argument list, where `:` also introduces a value label, a ternary MUST be parenthesized: `f(flag: (c ? a : b))`.

Any `?` the grammar cannot classify this way is a syntax error, not a guess. Whether the ternary form survives at all is S-45.

## Rejection requirements

Parser/type checker MUST reject: unsupported extension without migration permission; ambiguous dual-file imports; invalid compound keywords; actor declarations masquerading as classes; assignments as conditions; invalid mutable writes; invalid generic specializations; illegal source-lifetime escapes; unclassifiable `?`, `as` or line-break uses; same-scope redeclarations; reserved words used as free identifiers; and source features not lowerable on the selected backend before producing misleading executable IR.
