# Parameterized select retirement and FAIR rank v1

Run `bash formal/verify-select-narm-retirement-fair-rank-v1.sh` with Z3 installed. The gate requires precisely seven UNSAT and four SAT responses in the prescribed order; solver nonzero exit, unknown, missing/extra responses and mutation failure all fail the gate.

## Scope
For arbitrary finite positive N and any valid arm i, the projected invariant proves that at most one winner publishes, armed losing arms claim cleanup exactly once (including late arm), and terminalization prevents further commit callbacks. All N arms are preregistered and successful commit is a trusted atomic readiness/consume input. Cleanup *claim* is not physical completion. The proof is not a concurrent memory-model or implementation refinement proof.

For a fixed generation, define cyclic distance from the cursor to a continuously eligible target as the nonnegative rank in [0,N-1]. If the first eligible winning arm is not the target, the cursor advances strictly closer to the target. At rank zero the target must win. Thus service occurs within N successful commits under the specified eligibility and progress assumptions. Misses, defaults and cancellation are outside these successful-commit transitions and must not advance cursor in the implementation. No wall-clock bound, adversarial scheduler progress, or dynamic mutation fairness is claimed.

Negative controls suppress late retirement, duplicate retirement, freeze the FAIR cursor, or skip a continuously eligible target. All must produce SAT counterexamples. Initial qualification: carrier run 49355809955 (Z3 4.8.12), exact proof head c604552b08e62ab3d0ece7c3b84fd9e45fe71b84. No source compiler support status changes.
