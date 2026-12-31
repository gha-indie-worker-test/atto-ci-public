# Named argument punning v1 — language-owner direction

Status: TARGET / backend and formatter execution not established by this document.

## Surface

At an immediate argument-list item boundary, `:identifier` is an explicit name-bearing argument expansion. Resolve the lexical value in the caller's scope. For an ordinary non-Pair operand it is shorthand for `identifier: identifier`; for the authenticated nominal `Pair<V>` it uses the Pair's statically proven key as the argument label and its value as the actual. It is not positional syntax, a Record, an omission marker or a general unary expression. See [Pair-key named argument expansion](pair-key-named-pun-v1.md).

```atto
await demo.emit(demo.EnrichedEvent(
  :event,
  :user,
  recent_logs: snapshot
), cfg);
```

Equivalent explicit initializer: `demo.EnrichedEvent(event: event, user: user, recent_logs: snapshot)`.
The existing admitted generated-struct spelling `demo.EnrichedEvent(:event, :user, recent_logs = snapshot)` is also a target. Strongly prefer colon explicit labels; equals labels are equally valid on statically name-bearing callable surfaces, including mixed separators. Do not reinterpret an assignment or Pair, relax custom-constructor admission, or change generic metadata `<T=Type>`, declaration defaults, or other equals syntax.

Scope: generated nominal fieldwise construction and statically name-bearing callable argument lists (free, qualified, method, constructor) where ordinary explicit labels are already admitted. Other forms reject rather than infer a runtime name. A pun never bypasses constructor accessibility or ownership checking. An ordinary positional argument before a pun is governed by the existing positional-prefix rule.

## Parsing and checked lowering

```ebnf
named_value_argument = IDENT (":" | "=") expression | ":" IDENT ;
```

Explicit equals and colon labels share a single checked binding role. Recognize the leading colon only at the immediate argument item depth, followed by one eligible identifier and an item terminator (comma or closing delimiter). Reject `:x + 1`, `:obj.field`, `:42`, `:`, and unbound or non-value names. Explicit `x: expression` remains available for arbitrary expressions. Do not reinterpret `f((:x))` or `f({:x})`: these are explicit Record expressions under their existing profile. This supersedes the earlier rejection of immediate `f(:x)` in the Record capture candidate only. No change to standalone expression, pattern, map, Pair, or kind-marker grammar.

Preserve a distinct unresolved pun AST role (or equivalent lossless metadata) until nominal type and static key resolution. Only then lower to the same checked named-actual plan as `x: x` for non-Pair values, or the static key plus checked payload projection for Pair values. Retain diagnostic spans. Resolve the caller binding and target slot through ordinary checking. Duplicate labels (including mixed spelling), unknown labels, unknown lexical values, positional collisions, missing required slots, type mismatch and moved/inaccessible values reject with no artifact. No new implicit move, copy, borrow, default, reflection, boxing, or allocation. Evaluate callee/receiver then each actual once in source order; bind checked temporaries in formal order. The corresponding explicit and shorthand forms have the same checked binding, effects, ownership and ABI modulo source positions and permitted projection temporaries. No hidden suspension.

## Formatting

Prefer `:x` for an already admitted named argument with an exact bare lexical identifier x only if non-Pair identity is proved. For a Pair, `x: x` passes the entire Pair and is NOT equivalent to `:x`. Never rewrite without the type/semantic proof; otherwise preserve the explicit form. Prefer `x: expr` for explicit named arguments. Preserve source item order, comments, and semantics. The ordinary formatter may normalize positively classified equals-labeled calls to the strongly preferred colon spelling with semantic preservation; a style-preserving mode may retain equals. Independently specified fieldwise construction remains separate. Do not guess from punctuation. On ambiguous/unverified source preserve the input, and never touch generic labels, assignment, Pair or formal defaults. Formatting twice must be idempotent; parse and checked IR round trip must preserve meaning.

## Verification

Require exact-head compiled positive and negative guests for each compiler/backend and formatter round-trip checks. Include mixed labels, reordered slots, qualified construction, nested calls, caller lexical shadowing, optional slots, ownership failure and side-effect order. Existing grouped Record grammar is an explicit negative-control boundary. A parser-only or bounded reference result is not guest execution or general backend parity. Unsupported profiles fail closed and report their status.
