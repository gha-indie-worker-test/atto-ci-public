# Simultaneous escape-fact edits (reference model)

This model extends the single-edit incremental reference. It verifies a
bounded graph algorithm, not compiler extraction or the index database.

Let G and G' be the old/new finite retention graphs, and S and S' their
seven-bit root maps, including UNKNOWN for partial coverage. Let D be the
forward closure under G union G' of all destinations of changed edges and
all nodes whose root mask changed. For nodes outside D, roots did not change,
there are no changed incoming edges, and no edges from D in either graph.
Consequently every old/new path to an outside node uses unchanged outside
edges and roots; its least-fixed-point mask is unchanged.

Inside D, start at the new roots. Treat the unchanged outside masks as fixed
incoming facts, and propagate over G' until the least fixed point. Every
new root-to-node path either begins inside D or enters D from an outside
node; after entry it cannot leave D. Thus the recomputed masks are exactly
the new full-graph masks. In particular, deletions require resetting dirty
nodes, not merely OR-ing new facts into old masks. This path argument is
written, not a mechanized unbounded theorem.

The executable reference checks all 2-node graph pairs, mixed root patterns
and coverage transitions (262,144 cases), and all 3-node graph pairs with
deterministic mixed roots and all four coverage transitions (1,048,576).
Three deliberately faulty updates must disagree with the independent
root-reachability oracle. Coverage remains partial where specified; this
is not a storage-placement authorization.

Run: node formal/escape-multi-edit-reference-v1.mjs
