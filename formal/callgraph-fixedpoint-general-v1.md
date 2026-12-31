# Finite closed call graphs: certification versus effect closure

Companion to #377 and compiler tests atto-source.rs#864/#866 and
atto-source.llvm#1175. These are mathematical algorithm contracts, not
proofs of the parser, typed IR, emitted code, allocator, WCET or host GC.

Let G=(V,E) be a finite directed graph of n known functions. Edges point
from caller to callee. Local eligibility L(v) and local effect set B(v)
are supplied by the checked frontend; their correctness is a separate
refinement obligation.

## Conservative scalar certification (Rust profile)

Initialize P to the empty set. Repeatedly insert a vertex v iff L(v)
and every outgoing neighbour is already in P. Never remove vertices.
A full pass visits all vertices; stop on a pass with no change, or after
n passes. This algorithm may reject recursion even if its actual stack
usage is bounded.

**Soundness.** Induct on individual insertions. Initially the claim is
vacuous. Upon inserting v, v is locally eligible and all its immediate
callees have already been inserted. Every vertex reachable through a
callee is therefore locally eligible by the induction hypothesis.
Assign each newly inserted vertex its unique insertion index r(v).
Every outgoing edge from a certified vertex has strictly smaller rank
at its destination. A reachable cycle would require a finite sequence
of strict decreases returning to the same integer, a contradiction.
Thus the reachable graph of each certified vertex is acyclic and
locally eligible everywhere. This argument also applies to in-place
updates during a pass.

**Completeness for this restricted property.** If the reachable graph
of v is acyclic and all its vertices are locally eligible, define its
height h(v) as the length in edges of the longest path from v.
A leaf has height zero and is certified on pass 1. Inductively, every
callee of a height-h vertex is certified by pass h; hence v is
certified by pass h+1, independent of scan order. Since h is at most
n-1, n passes suffice. Early termination is sound because a no-change
pass is a fixed point; no later pass can insert another vertex.

## Transitive effect closure (LLVM profile)

For a finite effect universe U, initialize R(v)=B(v). On processing v,
set R(v) to B(v) union all R(w) for outgoing neighbours w. If R(v)
changes, enqueue every parent of v (deduplicating queued vertices).
Initially enqueue all vertices.

**Monotonicity.** Every earlier contribution remains present because
neighbour rows only grow. Induct over processing events; the first
update includes B(v), and subsequent updates include the contributions
of the previous update. Therefore at most n*|U| strict effect insertions
occur. Each growth event enqueues finitely many parents, so the queue
eventually empties, even for cycles.

**Soundness.** Each element of a row has a reachable local witness.
Initially the witness is v itself; when an effect is propagated across
v->w, prepend that edge to w's existing witness path.

**Completeness.** At queue exhaustion every row contains its own
local effects and every outgoing neighbour's row. Indeed, the initial
queue covers every vertex and each change in a child schedules its
parents, so any stale parent must still be queued. Induct over path
length: every effect of any reachable vertex belongs to the root's
row. Together with soundness this proves equality with the union of
all reachable local effects.

Cycles are permitted in this effect-set computation. Absence of
alloc in that union is NOT proof of termination, stack boundedness,
deterministic timing or absence of host runtime allocation.

## Refinement obligations

- Preserve exact checked call targets and enumerate every reachable
  effectful instruction; unknown operations must not be silently pure.
- Treat implicit ABI helpers, cleanup, suspension and host imports as
  distinct effects. Allocation classification must match backend lowering.
- Inspect emitted artifacts and execute positive and negative guests.
- Keep certification and effect inference separate; do not infer a
  Rust-style bounded-call graph from LLVM's effect closure.

These are general finite-graph mathematical arguments. The companion SMT
file checks elementary rank/order and set-propagation lemmas only; it
does not machine-check the complete inductive proofs.
