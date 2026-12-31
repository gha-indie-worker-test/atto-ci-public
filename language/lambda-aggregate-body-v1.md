# Lambda aggregate return boundaries v1

Owner direction, 2026-11-28: a lambda returns an ordinary Map literal with an explicit grouping boundary, e.g. `|int x| -> ({=>})`. This amendment extends merged #329 and #378; it does not replace their ordinary expression grammar or ownership rules.

## Target surface

| Body immediately after the lambda arrow | Interpretation |
| --- | --- |
| `{}` | block; no aggregate inference |
| `{=>}` | reject; ordinary brace commits to block |
| `({=>})` | explicitly empty Map |
| `({"foo" => x})` | nonempty Map |
| `({"foo" -> x})` | nonempty Map using the existing slim Entry arrow |
| `({})` | existing contextual brace literal (anonymous Map default, definitive empty Record context allowed) |
| `.{}, (.{})` | empty Record |
| `{:}, ({:}), (:)` | empty Record |
| `{||}, ({||})` | empty Record |
| `{:, name, age}` | marked Record, existing #378 capture semantics |
| `.(), (||)` | empty Tuple |
| `.(x), (|x|)` | singleton Tuple |
| `(.)` | explicit Unit |
| `[]` | existing array/contextual empty Tuple rule |
| `{ return {=>}; }` | block containing an explicit Map return |

`{=>}` is a proposed expression-primary empty Map marker, not a nonempty Map prefix. Outside the immediate arrow-body boundary it can be used in ordinary expression contexts. Do not admit `{=>, ...}`. Preserve existing Map duplicate-key and hash/equality rules, existing Record label/capture rules, and tuple inference rules. The marker cannot override a non-Map expected type; use independently resolved Map<K,V> when known. Follow the v3 anonymous empty Map default otherwise, without introducing implicit managed boxing or a new dynamic-allocation fallback on an AOT profile. If that profile cannot lower the resulting type, diagnose unsupported before artifact emission.

## Deterministic boundary

At the immediate lambda body boundary, an ordinary opening brace selects Block, except existing unambiguous explicit Record introducers: contiguous brace-bar, or brace-colon followed by closing brace or comma. Dot-opener is recognized by the existing primary-only adjacent lexical rule. Parentheses enter ordinary expression grammar. For the explicit marked Record alternatives, consume the marker and commit before parsing payloads. A malformed marker is an error, not an opportunity to retry as Map or Block. This gives disjoint lookahead classes once the lexical tokens are identified. Ordinary unmarked brace aggregates (including capture-only forms) require grouping at the arrow boundary in this candidate; direct capture-only `-> {:name}` admission remains deliberately unapproved. This distinction does not affect ordinary expression-primary `{:name}` elsewhere.

The proof argument is by cases on the first token and, for ordinary brace, the next two tokens. Block, marked Record, and non-brace expression classes are pairwise disjoint. Induction on nested expression depth preserves local delimiter ownership when entering an expression, rather than inheriting the outer arrow-body mode. This proves the local dispatch rule for well-tokenized prefixes, not full language grammar unambiguity. Existing lambdas, Entry, match/control-arm, callable types and other expression productions retain their own arrow ownership. Lexer, full parser and formatter integration require independently executed regression tests.

The formatter must retain the required grouping when an ordinary brace-valued expression is the immediate lambda body. Do not rewrite `-> ({})` to `-> {}` or `-> ({=>})` to `-> {=>}`. Equivalent explicit Record/Tuple spellings retain kind, arity, contextual checks, source order and ownership. Preserve adjacency of dot-openers and all explicit marker spellings. A zero-slot value does not erase a callable parameter or its side effects.

## Allocation and full AOT

Use existing resolved aggregate IR operations, not host objects or reflection. Record and Tuple closed shape and member types are compile-time facts; zero-size storage must preserve logical kind/arity. Map construction uses statically resolved key/value types and the current contextual allocator. Stage evaluated operands exactly once in source order (key before value); perform all fallible preparation, including allocation/duplicate and hash/equality checks as applicable, before publication. On failure release every acquired owned temporary, including the partially constructed operand; no implicit process-managed-heap fallback. Follow the ordered-owned-staging contract, including its restrictions on unique owned temporaries and non-failing commit; borrowed/shared operands, failing destructors and reentrancy need separate verification. No claim of actual allocation-free code or whole-program zero GC follows from this model.

## Executed reference model

`node conformance/formal/lambda-aggregate-body-v1.mjs` exercises a reduced, prelexed parser and independent AST-driven formatter over nested generated values to depth three; it detects removal of required grouping; separately checks a finite context partition and abstract unique-resource staging. Authoring execution: 1,190 round trips, 149 grouping-removal mutation detections, 16 directed membership/kind vectors, 42 abstract context partition checks, 13,123 ownership schedules, and 6,015 partial-cleanup mutation detections. The staging model uses at most six operands and two abstract owned resources per operand. It does not model actual heap pointers, aliasing, allocation or hash behavior. This is HOST_ONLY evidence, not production compiler, lexer, formatter, source borrow checker, SMT, or guest execution.

All compiler targets require exact-head positive guest and negative no-artifact cases. Exercise actual emitted ABI and kind/arity, nested aggregate returns, typed empty Map, source-order effects, duplicate handling, allocation failures and cleanup, allocation-domain instrumentation and full AOT compilation where applicable. Reject unimplemented cases without claiming parity.
