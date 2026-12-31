# Weighted checkpoint certificate v1

A compiler that has proved each block's positive committed-work cost and each
checkpoint's actual exit semantics can submit a complete directed CFG to a
conservative reference checker. Removing outgoing edges of certified checkpoint
blocks must leave a DAG. In topological order compute maximum cost at entry,
including all blocks as possible starts. Reject if any block's entry rank plus
its own cost exceeds the configured budget. A checkpoint resets work only
**after** its block executes, not before. Duplicated edges are permitted, but
every target must be valid even on a checkpoint block. The standalone profile
limits graph size to 4096 blocks and 65536 edges.

Local rank inequalities constitute an inductive certificate: each uncut edge
strictly increases rank because cost is positive; every block exit stays within
budget; a genuine checkpoint resets the accumulator. This strengthens the
cycle-only check in LLVM #1281 (a long acyclic path can exceed a budget).
It is not a compiler instrumentation, machine instruction, call graph,
foreign call, scheduler liveness, or hard real-time proof. A backend must
independently validate complete CFG edges, conservative positive costs, and
actual checkpoint execution before using this certificate to admit guest code.
HDL actor execution remains unsupported.

The test enumerates all 512 three-node directed graphs, 8 checkpoint masks,
8 positive cost assignments, and budgets 1..6, independently checking every
path from each block and validating returned ranks. Controls exercise uncut
self loops, true checkpoint loops, over-budget paths, duplicate edges, malformed
targets, zero work, invalid budgets, unreachable cycles and integer overflow.
