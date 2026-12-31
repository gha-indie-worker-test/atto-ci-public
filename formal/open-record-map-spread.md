# Open Record<any> spread — candidate amendment (2026-11-28)

Owner direction: `const Record<any> r = { ...some_map };` must work for a Map with string keys, even when the exact finite key set is not statically known. `const Record r = (:);` is the normalized constructor, whose keys are identifier-compatible and whose static shape can be used for named call spreading. Reconcile #324 and #329 rather than silently reinterpret their existing closed Record rules. This is a language target, not a backend implementation.

- The open destination retains exact decoded string names, including whitespace, punctuation and case. No trimming, case folding, coercion or Unicode normalization. Record keys are strings in this target; Symbol and other non-string Map keys are rejected without implicit conversion.
- Context commits the braces to Record construction, not Map construction. Without definitive open Record context, preserve existing literal-kind rules. Closed statically shaped Records require proof of all required fields, absence of unknown fields, and field type compatibility.
- Open records preserve whole payloads (including Pair and Unit) and field presence; they do not consume a nested Pair merely because its key agrees. Type any does not waive ownership/lifetime constraints. Use a stable source snapshot/ownership-safe traversal, evaluate once in source order, and prevalidate collisions before publishing the destination. Static duplicates reject at compile time; runtime-dependent duplicates need a checked failure with no partially published Record. Exact failure API and transfer rollback implementation remain decisions. Do not imply copy or move authority from spread.
- Normalized keys are valid variable/parameter labels, not renamed strings. A normalized constructor alone does not prove all required formal types: named spread requires an independently resolved static shape, exact matching of formal names, no duplicate argument assignment, and type/ownership compatibility. An open Record<any> is not automatically eligible, even if its runtime keys happen to be identifiers. An explicit checked shape refinement is a future option.
- Do not introduce an incompatible nominal representation merely from delimiter spelling; representation of open vs closed shapes and the proposed DynRecord alias must be reconciled separately.

## Targets (NOT_EXECUTED on compilers)
| Scenario | Expected |
| --- | --- |
| Record<any> spread from Map<string,int> with runtime keys | accept |
| exact keys "foo", "Foo", "foo ", "Content-Type" | preserve all four |
| Map<int,int> spread into Record<any> | reject |
| Record<any> spread from map containing nested Pair or Unit | preserve whole value and presence |
| collision with explicit field or another spread | atomic failure |
| closed Record spread from unproved Map shape | reject |
| f(...r) with independently known normalized compatible record | accept |
| f(...r) with open runtime shape | reject without refinement |
| unknown formal name, incompatible value or invalid ownership | reject |

## Formal model
Run `z3 formal/open-record-map-spread.smt2`. Authoring execution against libz3: 10 UNSAT counterexample queries and 3 SAT witnesses. The model uses arbitrary abstract key/value sorts and pointwise presence/value arrays; string-domain, static shape, formal compatibility and loan admission are assumptions supplied by the checker. It establishes the stated equations, not correct Unicode lexing, actual ownership checking, atomic concurrent snapshot implementation, or parser/IR/guest refinement. All backend statuses are NOT_EXECUTED.

## Owner-directed quotation and computed-key amendment (2026-11-28)

Explicit normalized `(:, ...)` uses identifier-compatible string keys; canonical quoted labels use single quotes. Explicit denormalized `.{...}` uses arbitrary exact string keys; canonical quoted labels use backticks. A definitive Record context on ordinary braces also selects denormalized Record; a formatter without semantic proof must leave ambiguous ordinary braces unchanged. Do not turn ordinary strings, character literals, map keys, Pair keys or named arguments into Record labels. Preserve decoded key identity, including literal backticks, backslashes and literal `${` sequences. The compiler's shared escape grammar must distinguish escaped interpolation from actual interpolation; formatter conversions require a verified decoder/encoder round trip.

```atto
const Record a = (:, 'foo' = "bar");
const Record b = .{`foo` = "bar"};
const foo = "xyz";
const Record c = .{`${foo}` = "bar"};
const Record d = .{[foo] = "bar"};
```

The last two examples produce the exact key `xyz`, not `foo`. A bracket operand must type-check as string, not Symbol, integer or arbitrary object. A template uses existing interpolation semantics and must yield string. A proven compile-time key is a closed structural field even when constructed with a template or bracket expression. A runtime-dependent key requires an open shape (e.g. Record<any>, or inference where supported), never a fabricated static field. Normalized Records require proven static identifier-compatible keys; no implicit identifier sanitization. The independently checked constexpr target in #329 and formal/constexpr-record-key-admission-v1.md may admit normalized computed labels only after resolving a valid identifier at compile time. The bounded JS candidate #337 initially rejects normalized computed labels; do not treat that implementation limit as a permanent language restriction. Runtime-dependent normalized labels are not admitted. Evaluate keys and values exactly once, left-to-right, key before its value, using checked construction; duplicate exact keys reject, statically if provable and otherwise with atomic failure. Runtime failure behavior and rollback remain to be specified. Do not rewrite `[foo]` into a string literal or template, or simplify an interpolated key without semantic proof. This supersedes the delimiter assignment of earlier candidate #326 for Record computed keys; its separate Symbol constructor remains independent.

Formatter companion: atto-format #111. No backend or guest execution claimed by this amendment.

## Multiple operands: publication invariant

The accompanying `open-record-spread-transaction.smt2` models two stable, internally unique exact-key batches (a literal/computed field can be a singleton batch). Check all three intersections before publication: preexisting destination vs each batch, and the two batches against each other. A late failure preserves the previously visible presence map and payloads. Locally executed with libz3: nine UNSAT counterexample queries and three SAT witnesses, including a late-collision partial-publication countermodel. This is an abstract two-batch model over arbitrary keys and opaque values; it does not prove arbitrary-length iteration, key evaluation order, effect rollback, exception cleanup, source mutation isolation or compiler/runtime refinement. The source workflow checks all three models. Compiler fixture targets must include a literal/computed duplicate, a duplicate across two spread operands, a late non-string/loan/evaluation failure, nested Pair/Unit preservation, and exact distinct keys containing case/whitespace/punctuation. No guest result is claimed.

## Arbitrary-length staging induction

The new `open-record-spread-induction.smt2` checks a pointwise invariant over arbitrary keys and finite sequences of stable, internally unique input batches. Staged key presence matches a ghost accepted-prefix history, and staged payloads match the whole original values. Initially both histories are empty; each admitted transition preserves the invariant. Failed transitions leave staging unchanged, set a sticky failure flag, and cannot publish. The abstract final commit preserves existing fields and exposes precisely the accepted history. Local libz3 execution: 12 UNSAT counterexample queries and four SAT witnesses, including three weakened-guard controls. Assumptions: stable snapshots, prechecked batch uniqueness/ownership/evaluation validity, an immutable destination during staging, and atomic final publication. This does not prove concurrent mutation, effect or ownership rollback, resource reclamation, empty-input finalization implementation, or production compiler refinement. Source CI runs all three formal models.

## Integration boundary

This open-shape model is complementary to the merged closed-key constexpr model in `formal/constexpr-record-key-admission-v1.md`. Its runtime-dependent construction target is not permission to change closed Record semantics or silently reinterpret other delimiters. Keep runtime failure API and rollback as explicit follow-up obligations. Source head 6d36a86a19dbdad129596c85d327c462a06301fb passed all three models in hosted run 46201479383 (31 UNSAT, 10 SAT); retest the integrated branch. No backend implementation is established by these equations.
