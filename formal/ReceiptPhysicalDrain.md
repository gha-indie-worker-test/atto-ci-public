# Receipt physical-drain conservation

A serialized, trusted-host abstract transition model for one tracked reservation slot and arbitrary fixed charges from other slots across two pools. All amounts are symbolic u64 values. Up to 256 physical holds; cancellation closes new admission but preserves both pool charges and outstanding holds. A distinct dispatch obligation must be acknowledged, all physical holds released, and a trusted final physical-quiescence attestation supplied before sealing. Only a sealed reservation can refund and advance its nonwrapping generation.

Run `z3 -smt2 formal/ReceiptPhysicalDrain.smt2`; expect 16 UNSAT followed by 5 SAT. The five SAT predicates witness weakened guards, not compiled mutants. The existing two-ledger conservation model covers a separate topology; this model does not establish a composition theorem for multiple draining slots.

Assumptions: authenticated/stable owner and generation supplied by trusted host, individually valid retain/release accounting (not a unique lease-ID protocol), honest final attestation including physical resource close, no effects outside the serialized model, and fixed other-slot charges during the operation. No claim of per-lease duplicate release rejection, liveness, C/Rust/Java implementation refinement, actual OS close correctness, or crash durability.
