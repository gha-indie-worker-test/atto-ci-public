# Conditional return: formal boundary model

Run `python3 formal/check-conditional-return-v1.py` with Z3 installed.
The QF_BV model quantifies over all 64-bit integer patterns, boolean values,
two abstract success/failure sum tags and byte-level marker predicates.
The scanner model assumes the existing lexer correctly recognizes the complete
return keyword, source adjacency and statement position. It does not verify
UTF-8 decoding, comments, lexical scanning, parser recursion or compiler code.
The control-flow model assumes one operand-evaluation event; it verifies the
exclusive exit/fallthrough partition and tag-gated projection, not actual
evaluation multiplicity, exception unwind, lifetime or cleanup implementation.
The finite-list lemma is an induction step with the empty list's membership
predicate false; the grammar separately rejects empty selectors and caps lists.
Explicit matching is limited to scalar int and bool here, not union lowering.

All eleven counterexample queries must be UNSAT; the final query must be SAT
to establish a reachable approved zero-valued Option payload. Solver errors,
unknown results, missing queries and extra output fail the checker.

The normative distinction is adjacency: `^?` and `return?` are prefix statement
markers; `^?=` and `return?=` are longest-match explicit forms. A gap or comment
between head and question mark never forms a marker. A gap before equals never
forms the explicit marker. The suffix is parsed as a complete expression:
`return? condition ? 42 : 0;` conditionally returns the ternary result,
whereas `return condition ? 42 : 0;` always returns that result.
Ordinary postfix propagation remains independent.

No backend gets a passed status from these model results. Executable source
tests must independently demonstrate lexer/parser behavior, operand evaluation,
type checking, payload extraction and branch selection. A refinement proof
connecting production compiler IR and the model, general union/affine ADT
semantics and unwind/ownership remain future obligations.
