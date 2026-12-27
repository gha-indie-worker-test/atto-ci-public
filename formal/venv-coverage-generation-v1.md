# Coverage generation invalidation

Executed locally via Z3 4.13.3.0 C API: eight UNSAT safety queries, three SAT reachability/negative controls. SHA-256: f719b9b7282cc0e37c64fe246381522dcb929be9b7d68dfaa0173e2b2f648f84. Run `z3 formal/venv-coverage-generation-v1.smt2`.

This abstract transition resets the 112-cell bitmap when selected identity changes, admits only a qualified receipt for the replacement identity and an in-range cell, and preserves monotonic/idempotent coverage without rotation. Identity is an abstract 256-bit token; qualification is a trusted abstract input. It does not establish collision resistance, producer authentication, filesystem atomicity, multi-thread linearizability or actual compiler behavior. A production implementation must bind all selected identity fields, serialize publication and re-evaluate receipts for the active identity. No production qualification cells are changed.
