# Conditional success-gated return (AttoLang v1)

Status: owner-approved language target (2026-11-28); backend and formatter execution must be independently verified. This extends [caret return](return-shorthand-and-sequences-v1.md), not postfix failure propagation.

## Grammar and meaning

```atto
^? lookup();                  // return the present payload
return? calculate();         // identical long spelling
^?=42 candidate();           // return candidate only if it equals 42
^?=[1, 42, 99] candidate();   // return candidate if any alternative matches
```

```ebnf
conditional_return = ("^?" | "return?"), expression, statement_terminator
                   | ("^?=" | "return?="), approval_selector, expression, statement_terminator ;
approval_selector = approval_literal | "[", approval_literal, {",", approval_literal}, "]" ;
```

The operator marker is contiguous and recognized by longest match. It is statement-only and consumes the entire following value expression (including pipelines, ternaries and value match). Postfix `?` remains a separate operator with its existing precedence. Whitespace is allowed between marker, selector and operand, but not within the marker. Reject missing operands, empty lists, trailing separators, malformed markers, and expression-position conditional returns. Preserve normal body-mode statement delimiters; ordinary caret returns, XOR and ternary grammar are unchanged.

Evaluate the operand once. For implicit approval, dispatch by the static operand type:

| Type | Approved | Return value |
| --- | --- | --- |
| Option<T> | Some | T payload |
| Result<T,E> | Ok | T payload |
| bool | true | original bool |
| int | nonzero | original int |

No recursive truthiness: Some(0), Some(false), Ok(0) and Ok(false) are approved. None, Err, false and zero continue normally. Unsupported types are diagnosed; this does not add general truthiness to if, boolean operations or match guards. No implicit wrapping or coercion to the callable's return type.

The explicit selector replaces the default approval rule. Initial scalar selector literals are bool and signed int; they compare against the original operand using exact typed equality, and the original operand is returned. A mixed list is valid only if the operand's static union admits those alternatives. No bool/int coercion. Selectors are compile-time constants, bounded by the usual pattern-list limits (initial portable limit 64); duplicate alternatives are errors. ADT structural selectors such as Some(42) and Ok(_) are an extension requiring checked pattern/payload semantics and their own conformance, not silently treated as scalar equality. Unsupported selector/operand combinations must fail closed.

## Control flow and ownership

The approved branch exits the nearest lexical callable using the normal typed return and unwind path. The rejected branch falls through, discarding the evaluated operand under its ordinary ownership/destruction rules. The operator does not suppress exceptions raised while evaluating the operand, does not implicitly await, and does not bypass effect, borrow, move, cleanup, actor critical-state or return-type rules. An affine carrier may transfer its payload only after the matching tag has been proven, and the rejected carrier must be cleaned up exactly once. Backends without the corresponding ownership proof must reject it. Conditional return alone does not establish a total return path unless exhaustiveness is independently proven; a fallback is normally required.

```atto
fnc first(Option<int> a, Option<int> b): int {
    ^? a;
    ^? b;
    return -1;
}
fnc choose(int a): int {
    ^?=[1, 42] a;
    return -1;
}
```

`^? match ... end` consumes a value-producing exhaustive match and applies the approval rule to that result. It is not an imperative `do match`; explicit callable returns inside procedural arms remain ordinary returns, not values filtered by the enclosing operator.

Formatter must preserve selector and short/long spelling unless an explicit style option requests a change; reformatting must not split the contiguous marker. Backends must report independent parse, typecheck and execution results, including exact compiler head, actual guest/native execution and expected results. No fixture, reference model or host-only test establishes backend parity.
