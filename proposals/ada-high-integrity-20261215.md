# High-integrity language design

Status: draft, non-normative. Related issue #858. Audit existing contracts before adoption.

## Proposed semantics
- Nominal types remain distinct even with identical representations. Range constraints are inclusive and checked at conversion and assignment; static violations are diagnostics.
- Predicates and contracts must be pure and terminate in verified scopes. Old-value snapshots must respect ownership and isolation.
- Fixed-point rounding, overflow and modular arithmetic must be explicit and backend-independent.
- Layout declarations require target ABI validation; reject overlapping fields unless explicitly sanctioned by existing unsafe rules.
- Definite initialization covers all successful paths; failed construction cleans up initialized fields.
- Reuse existing units, attributes, ADTs and actor state. Exact grammar remains open.
## Acceptance cases
Nominal mismatch, out-of-range literal, dynamic boundary, predicate failure, fixed-point tie, modular wrap, invalid layout, incomplete initialization, generic contract mismatch.

Reference: https://www.adacore.com/languages/spark
