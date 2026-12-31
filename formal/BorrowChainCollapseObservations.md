# Borrow-chain collapse and observable boundaries

Enumerates every directed successor graph on four helper nodes plus a leaf, each helper's abstract boundary kind (pure, trace, cleanup or unresolved dynamic dispatch), three logical call-depth budgets, and three checked i64 outcomes. The independent interpreter retains logical depth, traces, deferred cleanup, cycle rejection, budget denial, and checked arithmetic. The optimization may skip the physical chain only for acyclic, pure, resolved paths with sufficient logical call budget, preserving that logical depth. Four single-guard mutants must exhibit differences. This model assumes valid typed loan authority, provenance, exact ABI/location identity, and no hidden observable effect; those remain independent production proof obligations. It is not a recursion proof, general effect system, or authorization to remove actual tracing and cleanup.

Run `node formal/BorrowChainCollapseObservations.mjs`.
