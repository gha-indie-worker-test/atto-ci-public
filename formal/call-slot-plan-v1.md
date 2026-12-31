# Static call-slot planner: inductive safety model v1

Companion to atto-spec #321 and #325, atto-source.rs #754, and atto-platform-conformance #741. The existing 720-permutation host model remains separate. This is a source-independent abstract proof, not a competing compiler implementation.

Run `python3 formal/check-call-slot-plan-v1.py` with Z3 installed. The checker requires every named result in order, rejects unknown, malformed or missing results, and has a bounded subprocess timeout.

The integer/array transition system represents one already-resolved positional or named projection, or one empty operand. The initial state has no occupied slots; the signature is bounded to 1024 slots. The induction checks bounds, prefix occupancy, no writes outside the signature, monotone named phase, duplicate rejection and no loss of previous occupancy. The arbitrary witness index in the pointwise occupancy query establishes preservation for each index: a global precondition implies that pointwise precondition for any index. Empty operands leave the state unchanged. Each opaque value is stored intact; distinct named stores commute, but their source evaluations are not assumed to commute.

The twelve counterexample queries must be UNSAT. Four SAT queries establish one valid reversed named sequence and demonstrate what the model admits when duplicate protection, empty-operand phase preservation or overwrite prevention is weakened. These witnesses are not observed compiler bugs.

Local Z3 4.13.3.0 shared-library evaluation: 12 UNSAT, 4 SAT. Proof SHA-256: b44479176192349d72912dcf36f1a1d1ff5578b5c5b4eed5d5ef7bf4e70ca0c3. The CLI wrapper was not executed locally because the CLI was absent; its exact expected output was compared against the library output.

Limits: the model assumes authenticated name resolution and opaque whole values. It does not prove lexer/parser behavior, aggregate classification, complete batch preflight, defaults, missing required slots, ownership/cleanup, exception order, typed lowering, ABI mapping or compiler-to-model refinement. Compiler guests remain independently gated. Next: connect each backend's emitted slot plan and source-order evaluation trace to the reference, and demonstrate rejects without emitted artifacts on invalid source. No backend parity status is changed by this model.

## Solver portability follow-up

Source CI run 46199959570 checked out exact head daa5871afd087e576cc15edb6718178228d5b238, installed Ubuntu Z3 4.8.12 and failed at the solver invocation (exit 1). The prior wrapper hid the solver's captured output; exact cause remains unconfirmed. Switch the SMT logic declaration to ALL for compatibility with constant arrays in older solvers, without changing any assertion, query or expectation. Report the exit status and stdout/stderr on failures, retaining fail-closed behavior. Re-executed amended model with local Z3 4.13.3.0: 12 UNSAT, 4 SAT; SHA-256 fda2bb4fa1617ea377037e2a2bf39d9e61dbde326d7ee26d4cf3db91417e21a6. Source CLI retest required; no compiler refinement claim.
