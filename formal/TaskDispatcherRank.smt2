; Exact bound on visits to audited task dispatcher steps in one turn.
; Not a bound on instructions, host calls, opaque Run bodies or callees.
(set-logic QF_LIA)
(declare-const pc Int)
(declare-const target Int)
(declare-const fuel Int)
(declare-const budgeted Bool)
; Use the fixed maximum inventory 2048 as the stride.
(define-fun rank ((f Int)(p Int)) Int (+ (* (- f 1) 2048) (- 2048 p)))
(assert (and (<= 0 pc 2047) (<= 0 target 2047) (<= 1 fuel 4096)))
(define-fun legal () Bool (or budgeted (> target pc)))
(define-fun ends () Bool (and budgeted (= fuel 1)))
(define-fun nextFuel () Int (ite budgeted (- fuel 1) fuel))
; Every admitted running state has positive rank, at most 8,388,608.
(push) (assert (or (<= (rank fuel pc) 0) (> (rank fuel pc) 8388608))) (check-sat) (pop)
; Each continuing audited transition strictly decreases rank.
(push) (assert legal) (assert (not ends))
(assert (>= (rank nextFuel target) (rank fuel pc))) (check-sat) (pop)
; Remaining fuel is positive for continuing transitions.
(push) (assert legal) (assert (not ends)) (assert (<= nextFuel 0)) (check-sat) (pop)
; A rank of one cannot permit a continuing transition.
(push) (assert (= (rank fuel pc) 1)) (assert legal) (assert (not ends)) (check-sat) (pop)
; Nonvacuity: forward, budgeted backward, and last-fuel yield.
(push) (assert (not budgeted)) (assert (= pc 0)) (assert (= target 1)) (assert legal) (check-sat) (pop)
(push) (assert budgeted) (assert (= pc 2047)) (assert (= target 0)) (assert (= fuel 2)) (assert (not ends)) (check-sat) (pop)
(push) (assert budgeted) (assert (= fuel 1)) (assert ends) (check-sat) (pop)
; Missing audit admits nondecreasing rank on unbudgeted self-edge.
(push) (assert (not budgeted)) (assert (= target pc)) (assert (not legal)) (assert (= (rank nextFuel target) (rank fuel pc))) (check-sat) (pop)
