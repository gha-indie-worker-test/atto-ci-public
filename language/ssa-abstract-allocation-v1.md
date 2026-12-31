# Candidate SSA abstract allocation v1

Draft; companion to the phi-aware liveness contract and Rust #1699. No physical register aliases, ABI, native code, stack offsets, ownership, calls or suspension are admitted by this model.

For each block, constrain every live-in, live-out and instruction-point set to distinct cells. Constrain each outgoing edge live set. At each ordinary definition, additionally constrain the result together with the set live immediately after it, even when that result is dead. At the phi bundle, constrain all phi destinations together with the values live after the bundle. Dead destinations are actual writes. Branch operands are included before terminators. Never schedule edge copies before evaluating a conditional branch.

Cells comprise disjoint integer (including Boolean), float and unique abstract spill namespaces. Capacity of each namespace <=128. The allocator may reject when capacity is exhausted, even if another coloring would succeed. Assignment is global to a scalar ID; no splitting or spill reuse.

## Certificate theorem (mathematical)

Let S be the finite family of occupancy sets above and E the unordered pairs of distinct IDs co-occurring in some S. For an assignment a to disjoint cells, all restrictions of a to the sets in S are injective iff for every pair (u,v) in E, a(u) != a(v). Forward: the definition of E supplies a witnessing set. Reverse: any failed injectivity has two distinct IDs in one set with equal cells, contradicting the edge condition. This proves the reduction to interference coloring, not correctness of liveness or physical emission.

A greedy allocator extending a partial proper coloring with a cell not occupied by an assigned neighbor preserves proper coloring by induction. Fresh spill IDs are distinct from all previously assigned spill IDs and all register banks. At most |V| successful assignments are possible. Independently check the complete certificate directly against S, plus coverage, ID order, bank compatibility, capacities and unique spill cells. No optimality claim.

## Critical remaining boundary

Phi-source values coexist before copies; phi destinations coexist after copies. A destination may legally share a cell with an incoming operand that dies on that edge. Therefore virtual copy schedules MUST be reconstructed using assigned cells and validated against simultaneous snapshot semantics before physical emission. Simply substituting allocated cells into existing virtual copy schedules is invalid. Model scratch availability, non-phi live-through values, register aliases, same-cell identity, cross-bank moves and spills before accepting emission.

## Executed bounded abstract model

Exhaustively checked all 2,048 families of nonsingleton occupancy sets on four values and all 81 assignments to three disjoint cells: 165,888 graph-vs-direct-check comparisons, 5,091 accepted and 160,797 rejected, no disagreement. Removing the final group incorrectly accepted 12,543 configurations. Independently exercised all 64 four-value graphs, 16 register-bank patterns, and 125 capacity triples (0..4 in each bank/spill namespace): 128,000 configurations, 100,220 successful assignments with no detected conflict, type/bounds or spill-uniqueness error; 27,780 exhausted. These are executed JS abstract-model results, not compiled Rust or machine-code execution. No new SMT solver run is claimed.

Backend parity target: normalize interference pairs by SSA ID and check the same occupancy contract across Rust, LLVM, Cranelift, JVM, CIL, Forge, Wasm/Wasmtime and JavaScript. Native backends may choose different algorithms and register classes; observable guest behavior remains a separate qualification gate.
