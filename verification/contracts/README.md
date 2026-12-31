# Lean 4 contracts

Machine-checked reference artifacts; not production compiler certification.

- `Refinement.lean`: finite contract admission, effects/authority/budget/domain, reflexivity and transitivity.
- `Core.lean`: total structural one-step function and its graph relation on natural-number and Boolean expressions. Determinism is stated for two successors of the **same** expression. Literals have no successor. Positive controls cover both conditional branches and right-operand progress, with mixed or Boolean addition stuck. Reflexive-transitive reachability includes a checked addition example.

The natural-number arithmetic is deliberately unbounded; this does not model Atto checked i64, effects, actors or ownership. No theorem of general termination, progress, preservation or compiler refinement is asserted. Future work: typed progress/preservation, checked arithmetic, ownership and linking the step relation to actual compiler output.

The CI gate runs the exact source under Lean 4.19.0 and requires a deliberately changed addition rule to fail its checked example.
