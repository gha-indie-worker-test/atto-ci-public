# Epoch-bound receipt coverage

Executed using local Z3 4.13.3.0 C API, from a C++ driver checking the entire solver output: eight UNSAT safety queries, three SAT reachability/weakened-gate controls. SHA-256 `bb5a7a0101883d69a9ec4e3b5eb13952cd43efa6c2d5a9a8d9628a7624ddc886`. Replay: `z3 formal/venv-epoch-receipt-v1.smt2`.

Strengthens the identity-only coverage model: every successful publication changes epoch and clears prior coverage, even if identity is unchanged. An A→B→A sequence cannot restore the original epoch. Old receipts for the same identity must not count in the new epoch. Exhaustion preserves the selected snapshot. This is an abstract serialized transition, with qualification assumed, no authentication, persistence or actual concurrent implementation proof. The 112 production cells remain NOT_EXECUTED.
