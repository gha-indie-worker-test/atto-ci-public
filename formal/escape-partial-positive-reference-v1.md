# Partial positive escape evidence — reference contract

Companion to the Rust checked-new diagnostic inventory and retention witnesses.
A positive witness is evidence only for the observed graph. Let Eo be a
subset of Et, and So a subset of St for any one boundary bit. Every observed
path is a true-graph path by edge inclusion; therefore Reach(Eo, So) is a
subset of Reach(Et, St). This holds for each independent boundary bit and
unions of roots. It assumes valid witnessed edges/roots and does not prove
compiler extraction or dynamic feasibility.

Missing graph coverage is not negative evidence. UNKNOWN must remain set
for every partial node, including isolated allocations. The partial result
is never placement authority. An empty partial report is not a complete
empty graph. The producer's diagnostic envelope is not an authenticated
canonical escape-facts stream. No index admission or storage decision
follows from this model.

The bounded reference enumerates every 3-node full graph and every subgraph,
all full root sets and observed subsets, all seven bit positions.
An independent reverse-path oracle verifies inclusion. Counterexamples
illustrate reversal of retention direction, clearing UNKNOWN, and interpreting
an empty observed graph as complete. The path-inclusion argument above is
written, not a mechanized unbounded theorem.

Run: node formal/escape-partial-positive-reference-v1.mjs
