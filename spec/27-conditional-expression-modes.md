# 27 — Imperative conditionals and value-producing branches

**Status: TARGET; executable backend verification pending.** This revision records the user-approved conditional syntax and supersedes conflicting earlier conditional-mode proposals.

## Canonical forms

```atto
if ready do
    process();
else
    recover();
fi

val int v = if ready then 200 else 500 fi;
val int w = ready ? 200 : 500;
val int z = ready ? { return 200; } : { return 500; };

do if ready then
    process();
else
    recover();
fi

if ready {
    process();
} else {
    recover();
}
```

`if/ifnot/unless condition do ... [elif condition do ...] [else [do] ...] fi` is imperative: no implicit value, ordinary function return and loop transfers. All three imperative forms have identical statement semantics. Existing braced statement if remains self-delimiting and does not consume a following fi. Prefix `do if condition then ... [elif condition then ...] [else ...] fi` is an equally canonical imperative form. Only bare statement-position `if ... then` is migration-only. Do not reinterpret expression-position then as imperative. Preserve legacy parser behavior where necessary for migration.

The optional `do` after `else` belongs only to the imperative `if ... do` family. Write `else do` together on one line. A nested prefix statement beginning with `do if`, `do ifnot` or `do unless` on one line retains its own `do`. Put a nested ordinary if on the next line after the marker.

```atto
if first do
    process();
elif second do
    retry();
else do
    recover();
fi
```

## Value if

A value if requires else, fi, strict bool predicates and compatible non-void static result types. Optional elif arms use then. The final expression of each selected arm produces its value. A comma-separated expression sequence evaluates left to right, discarding intermediate values. A semicolon-separated statement/expression sequence evaluates left to right in lexical scope; the last expression yields its value even with a trailing semicolon.

### Purity of value conditionals

This target applies in every value context to if, ifnot, unless, each elif and ternary, including their block arms. It applies independently of the destination binding. Imperative conditionals retain ordinary effects, including when their body contains a separately checked value conditional.

Check the entire typed chain before reachability pruning or constant folding. Check each predicate, initializer, discarded prefix, final expression, explicit exit operand and implicit operation (including conversion and destruction). Recursively include resolved callee effects, getters, operator implementations, closures, generic instantiations and every possible dispatch target. Reject unknown effects, including unverified foreign calls. Report the offending operation and the call path where available. Never substitute a runtime purity test.

Immutable lexical bindings, scalar computation and proven pure calls are allowed. Reject explicit mutation even to arm-local storage, ambient mutable reads, I/O, time, randomness, actor creation or messaging, channel operations, suspension and explicit throw, raise or panic. Existing checked arithmetic, cleanup, borrow and move obligations remain in force. Purity does not imply totality. Preserve the explicit exit targets below.

At runtime test predicates once in order until the first true predicate. Evaluate only that arm, or the fallback if none matched. Each arm has its own scope. A trailing semicolon preserves the final expression. The resulting value continues at the use site.

```atto
const int y = if x > 10 then
    const int twice = x * 2;
    twice + 1;
elif x > 0 then
    x
else
    0
fi;
```

For x equal to 11, 4 and 0 the respective results are 23, 4 and 0. Reject an effect even in the fallback of `if true then 1 else io() fi` when io performs output. Reject `if 3 then 4 elif 4 then 5 else 8 fi` because integer conditions have no implicit truth conversion.

### Terminal values and explicit exits

Use `return if condition then ... else ... fi` to return a conditional value. Each arm may contain local bindings and a final expression with an optional semicolon. Use `if condition do ... else ... fi` for statements. A statement arm has no implicit result.

Accept a redundant terminal `return value;` or `^ value;` inside the arms of a returned value conditional. Both exit the enclosing callable. An outer return is reached only on normal completion. Never evaluate an operand twice or infer that an early exit resumes at a following statement. An explicit callable return inside a binding initializer still exits the callable. The existing braced ternary arm-local rule is separate. A formatter may remove a redundant marker only when target, type, effects, cleanup, and ownership disposition are unchanged.

Check every reachable exit independently, including moved places, terminal resource obligations and result type. A returning path does not join normal continuation. In particular, rejecting a bare transfer as a value does not prohibit an explicit return with a well-typed operand in a returned conditional.

```atto
val int x = if ready then 200, 300 else 500, 400 fi;
val int y = if ready then
    200;
    300;
else
    500;
    400;
fi;
```

Both yield 300 when ready and 400 otherwise. The final expression must be reachable and value-producing. Declaration-only, empty, void, incompatible and missing-value arms are rejected. Comma in the condition retains its existing condition-only meaning; nested call/collection separators are not arm separators. No global comma operator is introduced.

## Ternary

Single-expression ternary is equivalent to single-expression value if, with right associativity. A multi-statement ternary arm requires braces and explicit arm-local return or caret; an implicit tail alone is not canonical. Explicit result terminators are optional before the closing brace.

```atto
val int a = ready ? { 200; return 300; } : { 500; return 400; };
val int b = ready ? { 200; ^ 300; } : { 500; ^ 400; };
```

These returns exit the expression arm, not the enclosing function. Every reachable normal completion path supplies a value; return outside an expression arm retains ordinary meaning. The existing historical implicit ternary tail, where implemented, may be admitted in an explicitly selected migration profile, never silently substituted for explicit canonical return. No general standalone value-block, lambda or closure admission follows from this grammar.

### Aggregate arms and brace disambiguation

At the immediate start of either ternary arm, a bare `{` always opens an executable arm block, even when empty or when its contents resemble Record or Map fields. No lookahead, expected type, or parse-failure fallback may reinterpret it as an aggregate. A normal completion of an empty block is not a value. Use `struct{...}` for an explicit anonymous struct value (with field labels `name: value`) and `Record.of(...)` for explicit Record construction (identifier named arguments `name: value`). These are target constructor spellings, not a claim that they already exist in every compiler. `struct{}` and `Record.of()` denote their respective empty aggregates, subject to valid type/layout admission. They never denote empty executable blocks. Existing Record and Map literal forms outside direct ternary-arm entry are unchanged; ordinary explicitly grouped expressions retain their existing grammar. A named nominal struct initializer remains a separate form and must retain its nominal identity.

```atto
val s = ready ? struct{status: 200} : struct{status: 500};
val r = ready ? Record.of(status: 200) : Record.of(status: 500);
val t = ready ? { return struct{status: 200}; } : struct{status: 500};
val u = ready ? Record.of(status: 200) : { ^ Record.of(status: 500); };
```

The formatter must preserve these syntactic categories and never emit a bare aggregate brace literal as the first token of a direct ternary arm. The arm parser dispatches on its initial token; constructor field colons and nested conditional colons are consumed by their own grammar, not mistaken for the outer separator. Both arms must type-check, preserve aggregate identity and layout, and evaluate field expressions once in source order only in the selected arm. Use typed joins/destination storage without mandatory heap allocation or closures. No implicit Record-to-struct conversion is introduced. Unsupported aggregate shapes fail before artifact emission; backend support remains unverified.

## Shared semantics and lowering

Evaluate the predicate once and only the selected branch. Check both branch types, scopes and ownership statically. Transfer the selected result before reverse-order cleanup of remaining branch locals; do not duplicate an owned result or allow loans to escape. Lower to branch CFG and typed join/PHI or destination-passing storage, with no mandatory heap allocation, runtime code generation or tracing GC. AOT and actor/suspension cleanup need separate proof.

Formatter preserves canonical prefix do-if, suffix if-do, and brace forms; only legacy bare imperative then/fi migrates to if ... do ... fi. Preserve value then and explicit ternary arm return/caret. Do not change value/statement category or reorder expressions.

## Verification

The canonical source vectors and negative cases are in contracts/conditional-expression-v2.json. Require exact-head compiled guest execution, AOT where supported, negative checks, branch laziness and ownership cleanup, formatter round trips and backend receipts. A queued or zero-step CI run is NOT_EXECUTED. No backend is certified by this document.
