# Cleanup wake receipt identity

Exact u64 context and u32 generation/sequence widths, matching the managed
Rust candidate's local receipt. Nine UNSAT obligations and five SAT witnesses.
This models a serial transition with the current pending receipt, not actual
event readiness. The process-local context allocator begins at one and rejects
at maximum before wrap; generation reuse is guarded separately. No wire
authentication, hostile-memory isolation, compiler or weak-memory refinement.
A seeded missing-owner guard must make the first obligation satisfiable.
