# Immutable local provenance reference

The two-local abstraction separates immutable source declarations from mutable declarations, assignment and synthetic binding shapes. Initializers see only prior lexical identities. Duplicate reference occurrences and deduplicated dependencies are distinct inventories. A late unsupported tail discards the provisional body. The published count is a deliberately abstract subset of fact rows, not a full facts-v1 receipt.

Run `z3 -smt2 local_provenance.smt2`: six UNSAT safety obligations followed by three SAT mutation controls. Assumes authenticated source provenance, ordered scope and atomic publication. Not a parser, runtime, branch/phi, concurrency or full compiler refinement proof. Complements actual producer testing and the independent immutable local oracle.
