# Nested Record fragment — safety argument and bounded verification

Status: restricted grammar/typing model, not a proof of the full Atto parser or runtime. Owner-directed aggregate semantics: [v3](unit-tuple-record-v3.md).

## Scope and assumptions

Assume longest-match contiguous dot-openers and the existing tokenization of adjacent bars; comments and strings are lexically opaque in the production language. The reference checker models lowercase-leading ASCII static identifier fields, comma-separated lists of one or two fields, a scalar integer witness, empty aggregate spellings and singleton Unit tuple aliases. It deliberately excludes grouped nonempty scalars, Entry/Pair expressions, lambdas, quoted labels, effects, overload resolution, runtime allocation and ownership. Its implementation [nested-record-fragment-model.mjs](../conformance/nested-record-fragment-model.mjs) tries all fragment productions and counts complete derivations. The finite corpus is generated from 13 atom spellings, four Record delimiters, chains through depth 3, and two-field Records with both field orders.

## Syntax argument

For a nonempty Record, each of four distinct delimiter productions contains a nonempty field list; a field has a static identifier followed immediately by a field separator (= or : in this fragment). The first opener distinguishes dot and brace-bar forms; the next local token distinguishes bare empty parentheses/braces from named fields and bar-delimited products. The field separator is at the current delimiter depth, never inside a child. A closing delimiter is consumed by the production that opened it; commas separate complete child expressions. Adjacent dot-opener tokens cannot be formed across whitespace. In this restricted grammar, each atom has a distinct full token sequence and a nonempty Record begins with a field prefix absent from every atom. By induction on the number of nested Record constructors, each child has a unique complete parse, therefore each ordered field list has a unique sequence of child parses, and the matching opener/closer gives at most one complete Record derivation. This is a mathematical argument for the stated fragment, not the full lexical or expression grammar. The finite checker corroborates it; it is not a machine-checked induction proof.

## Semantic model

Kinds: Unit, Record0, Tuple0, Tuple1(Unit), Map(String,Any), Array, Int, and nonempty Record maps of field names to recursively computed kinds. These are disjoint tags, not payload sizes. The partial expected type C is resolved independently of the literal. Unmarked () yields Record0 or Tuple0 only when C is exactly that empty type; otherwise Unit. Unmarked {} yields Record0 only when C is Record0; otherwise Map(String,Any). Unmarked [] yields Tuple0 only when C is Tuple0; otherwise Array. A literal whose syntax explicitly fixes its kind ignores C for classification; compatibility is a separate check. Every Record child receives only its resolved expected member type, if available. Duplicate field names reject before a Record shape is admitted.

Canonical record type = sorted finite map from distinct static names to canonical child types. Canonical tuple type includes ordered slots and their count, even when every slot has zero payload. Exact compatibility means canonical type equality.

Properties, by structural induction:

1. Explicit-kind invariance. Atoms with an explicit marker return a constant kind independent of C. A nonempty Record constructor returns Record, never Map or Tuple, regardless of context. The induction hypothesis preserves every child's explicit kind.
2. Context locality. A child sees only its corresponding member context, not the entire outer type, sibling types or speculative expected types. With no member context, the default rules apply. An empty initializer cannot erase required fields or slots because exact compatibility subsequently checks the whole canonical shape.
3. Alias equivalence. For equal named fields with equal child types, the four Record spellings have equal canonical type. Record field order does not change type identity; this does NOT authorize reordering evaluation or side effects.
4. Zero-payload separation. Distinct tags and tuple slot count make Unit, empty Record, empty Tuple, one-Unit Tuple and empty Map pairwise unequal. A cross-kind coercion or erased slot cannot pass exact shape equality.
5. Duplicate denial. Distinctness is a precondition to constructing the finite map, so duplicate keys cannot silently collapse into a smaller shape.

The arguments presume correct lexing, resolved context and exact canonical equality. They establish neither preservation/progress of arbitrary Atto terms nor an ABI, borrow checker, allocator, formatter, or backend compiler refinement theorem.

## Executed bounded evidence

Reference model blob 65ce17f8f53b61a1d0640f0fcefc2909b763b27c was executed in an isolated V8 evaluation: 2,457 unique complete parses; 2,454 rejected malformed syntax cases (including crossed closers); 104 atomic context judgments; 80 explicit-kind checks within those judgments; 676 field-order equivalence checks; 1,456 recursive member-context checks; all 25 ordered comparisons of the five zero-payload kinds; four duplicate-name semantic rejections. These overlapping counts are not a count of unique full-language programs. Reproduce using Node with the script above.

Independent differential compiler verification: [atto-source.js #292](https://github.com/atto-lang/atto-source.js/pull/292), exact head 58bcde6d4dd682143c34ee69f8bb6c0e2059660f, compiler blob 42b8a1d101b5bc526bbce31392b648139cec8893. The new tests run 64 three-level delimiter combinations with a projected scalar result of 42; 880 resolved empty-leaf judgments (208 accepted/executed, 672 correctly rejected); 320 anonymous-leaf checks (144 accepted/executed, 176 rejected). For known supported kind mismatches the matrix demands E_TYPE_MISMATCH; unsupported Array/separated-dot cases require the scalar-profile diagnostic. Across both focused suites 40/40 groups passed (562 equality and 1,048 rejection assertions). Guest code was executed in an adapted V8 harness, not native Node ESM CI. No full-language proof or native backend parity claim.

## Follow-up obligations

Machine-check the inductive grammar and typing rules in a proof assistant or verified parser framework; add full-language token/context integration and ambiguity checks for lambdas, grouping, quoted keys, Entry/Pair, operator precedence, call arguments and type syntax; prove parser-to-typed-IR refinement, then effect order, lifetime/ownership and runtime representation preservation. Run exact-head compiled guest tests and formatter round-trips across every backend. Do not substitute this bounded reference corpus for those obligations.
