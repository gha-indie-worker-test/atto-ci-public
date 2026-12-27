# Typed task turn work composition

A local arithmetic reference accompanying the opt-in checked-IR work bound.
Every direct call occurrence contributes its own callee cost; mutually
exclusive arms may be summed conservatively. Reused cached callees retain
their longest-path height. The model checks compositional sums, a fixed
1,000,000-node per-step cap, conditional rank credit for at most 8,388,608
dispatcher visits, and u64 representability. The global coarse ceiling is
8,388,608,000,000 abstract node visits, not a recommended latency target.
Seven UNSAT obligations and four SAT witnesses. Removing the second callee
charge must make the first obligation satisfiable.

Assumes each local contribution and each child bound is sound, the audited
dispatcher strictly decreases rank, and every step finishes. Does not model
the checker traversal, synchronous recursion detection, actual Wasm runtime,
instruction costs, host execution, allocation, physical WCET or liveness.
