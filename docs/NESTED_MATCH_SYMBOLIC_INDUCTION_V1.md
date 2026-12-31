# Symbolic nested match completion, v1

This extends the bounded two-frame reference with a compositional integer proof.
The selected path has arbitrary finite depth; each scope registers an arbitrary
finite number of nonthrowing cleanup obligations. The model assumes sequential
execution and a fully resolved child summary. It does not cover cancellation,
throwing destructors, arbitrary control flow, concurrent effects, actual source
lowering, or machine integer arithmetic.

The base case uses an absent child. For the induction step assume the child
summary conserves registrations/releases and writes/publications, and has the
specified normal/abrupt publication count. The first two UNSAT obligations show
that appending one enclosing frame preserves this invariant. Mathematical
induction extends this summary property to arbitrary finite selected nesting.
The cleanup loop has a nonnegative, strictly decreasing pending counter and
discharges the next reverse-order identity exactly once. The ordering obligations
relate arbitrary cleanup identities to child completion, parent write and parent
publication. Five SAT controls witness failures under weakened behavior.

This is a symbolic reference proof, not a proof of all source/compiler executions.
Run the original bounded trace oracle independently:
`node tests/formal/nested-match-slot-publication.mjs`.
