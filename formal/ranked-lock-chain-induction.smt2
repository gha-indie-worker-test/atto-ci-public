; Abstract wait-cycle exclusion for integer lock ranks, not liveness or compiler proof.
; Each task waiting for a lock holds only strictly lower-ranked locks.
; Along a wait edge, if the owner is itself waiting, its requested rank increases.
(set-logic QF_LIA)
(declare-const start Int)
(declare-const r Int)
(declare-const next Int)
(declare-const k Int)
(define-fun inv ((v Int) (steps Int)) Bool (>= v (+ start steps)))
(define-fun edge () Bool (> next r))
; Initial rank of a zero-edge path.
(push) (assert (not (inv start 0))) (check-sat) (pop)
; Every additional edge preserves rank-distance induction.
(push) (assert (>= k 0)) (assert (inv r k)) (assert edge)
(assert (not (inv next (+ k 1)))) (check-sat) (pop)
; An arbitrary nonempty path cannot return to its initial rank.
(push) (assert (> k 0)) (assert (inv r k)) (assert (= r start)) (check-sat) (pop)
; At a concrete wait edge, the next requested rank exceeds the held lock rank.
(push) (assert edge) (assert (<= next r)) (check-sat) (pop)
; Reachable abstract positive path of two edges.
(push) (assert (= k 2)) (assert (= r (+ start 2))) (assert (inv r k)) (check-sat) (pop)
; Equal-ranked resources may exist, but a nonstrict rule allows an equal-rank edge.
(push) (assert (= next r)) (assert (>= next r)) (check-sat) (pop)
