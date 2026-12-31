; Abstract finite pending-graph ranking argument, for arbitrary N >= 1.
; A rank certificate is assumed nonnegative, bounded by N-1 and decreases
; strictly on each pending edge. This is not a proof of the rank generator.
(set-logic QF_LIA)
(declare-const N Int)
(declare-const steps Int)
(declare-const rank Int)
(declare-const next-rank Int)
(assert (>= N 1))
; Base: zero pending edges and an initial rank in range satisfy invariant.
(push)
(assert (and (= steps 0) (>= rank 0) (< rank N)))
(assert (not (< (+ steps rank) N)))
(check-sat)
(pop)
; Inductive preservation of steps + rank < N.
(push)
(assert (and (>= steps 0) (>= rank 0) (< (+ steps rank) N) (>= next-rank 0) (< next-rank rank)))
(assert (not (< (+ steps 1 next-rank) N)))
(check-sat)
(pop)
; At least N pending transitions cannot satisfy the invariant.
(push)
(assert (and (>= steps N) (>= rank 0) (< (+ steps rank) N)))
(check-sat)
(pop)
; A nondecreasing mutant invalidates preservation.
(push)
(assert (and (>= steps 0) (>= rank 0) (< (+ steps rank) N) (= next-rank rank)))
(assert (>= (+ steps 1 next-rank) N))
(check-sat)
(pop)
; Nonvacuity: a longest allowed chain boundary is reachable in the model.
(push)
(assert (and (= N 4) (= steps 3) (= rank 0) (< (+ steps rank) N)))
(check-sat)
(pop)
