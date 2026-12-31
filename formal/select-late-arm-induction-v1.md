# Late-arm retirement induction v1

The model represents a single two-case selection as a serialized atomic coordinator with a pending or terminal identity, two armed flags, revoker invocation counts, winner publication count and commit-callback count. Operations arm either case (idempotent in the oracle), attempt a failing or successful commit, or cancel. A loser is retired once when it is armed and terminal, whether it arms before or after settlement.

Four UNSAT checks establish initialization, invariant preservation for any finite action sequence by induction, terminal stability/no post-terminal callbacks and failed-commit nonpublication/nonrevocation. Three SAT controls expose omission of late retirement, duplicate revocation, and false settlement after a rejected commit. The model assumes atomic actions and terminating revokers; it is not a proof of the C++/CLR memory model, concurrent linearizability, scheduler liveness, or source lowering. Runtime trace oracles in LLVM #2347 and .NET #1135 provide separate bounded evidence. No backend support status changes.

Run: `z3 -smt2 formal/select-late-arm-induction-v1.smt2`; exact expected sequence: four unsat, three sat.
