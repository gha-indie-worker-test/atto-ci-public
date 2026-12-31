# Mutation-based proof validation v1 (candidate)

**Status: candidate method note. Mutation controls already appear in three places — the
`refinement-mutations.smt2` negative witnesses in `verification/contracts/`, the SAT-negative
controls required by the common-source proof-IR promotion rules, and the damaged-claim mutations
in the verification receipt tests. This document names the method so future proofs adopt it
uniformly.**

## Rule

Every safety rule or admission judgment that claims to be checked must have at least one
**mutation**: a deliberate weakening or corruption for which the verifier must produce a
counterexample (SAT witness, rejected record, or refuting trace). A proof with no mutation
control is untested against its own negation.

## Mutation classes

| Class | Weakening | Required verifier response |
| --- | --- | --- |
| Predicate drop | Remove one conjunct of an admittedness predicate | SAT witness satisfying the rest but violating the dropped conjunct |
| Boundary shift | Change a bound by one (budget, width, depth, generation) | Witness at the old boundary that the weakened rule now admits wrongly (or correctly refutes, both informative) |
| Identity swap | Substitute a nearby resource/actor/function identity | Witness showing settlement, fencing or binding breaks under the swap |
| Order flip | Exchange two cleanup or publication events | Trace witness violating exactly-once or ordering |
| Stale binding | Reuse a previous head's proof/receipt with current inputs | Record rejected as stale by the structural checker |

## Existing anchors

- `verification/contracts/refinement-mutations.smt2`: eight-bit effect/authority subsets and
  64-bit budgets; four conjunct-drop `check-sat` blocks plus a nonvacuity block.
- `verification/conditional-return-*.smt2`: nonvacuity/mutation witness comments (for example a
  stale zero-based index reading the wrong slot).
- Common-source proof-IR: mandatory UNSAT proofs **and** SAT negative controls on source mutants;
  receipt tests carry 23 invalid executed-claim mutations (historical counts).

## Adoption checklist for a new proof

1. Name the mutation class and the exact rule weakening.
2. Encode it as a sibling `.smt2`/`.mjs` witness file next to the proof, or a damaged record in
   the receipt test suite.
3. Run it: the verifier must report the witness, not merely `sat`/`unsat` in isolation.
4. Record proof digest and mutation digest together; a mutation that stops producing a witness
   after a rule change is itself a finding (the rule may have become vacuous).

## Open work

- Mutation coverage is currently per-artifact; a per-proof-family mutation inventory does not yet
  exist.
- Mutation of *compiler* transformations (as opposed to models) is covered by the
  [translation validation](translation-validation-v1.md) checklist and should cite it rather than
  duplicate it.