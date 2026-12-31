; HOST_ONLY: one slot, arbitrary finite positive generation bound.
(set-logic QF_LIA)
(declare-const M Int)
(declare-const g Int)
(declare-const issued Int) ; ghost: greatest generation ever issued
(declare-const phase Int) ; 0 available, 1 live, 2 permanently retired
(declare-const payload Int)
(declare-const token Int)
(declare-const value Int)
(declare-const op Int)
(define-fun inv ((G Int) (I Int) (P Int) (V Int)) Bool
 (and (<= 1 G M) (<= 0 I G)
      (or (and (= P 0) (< I G) (= V 0))
          (and (= P 1) (= I G))
          (and (= P 2) (= G M) (= I M) (= V 0)))))
(define-fun valid () Bool (and (= phase 1) (= token g)))
(define-fun enabled () Bool
 (or (and (= op 0) (= phase 0)) ; issue fresh identity
     (and (= op 1) valid) ; release and scrub
     (and (= op 2) valid))) ; write
(define-fun g2 () Int (ite (and (= op 1) (< g M)) (+ g 1) g))
(define-fun i2 () Int (ite (= op 0) g issued))
(define-fun p2 () Int (ite (= op 0) 1 (ite (= op 1) (ite (= g M) 2 0) phase)))
(define-fun v2 () Int (ite (= op 1) 0 value))
(define-fun before () Bool (inv g issued phase payload))
; Base, induction, fresh issuance and no stale mutation.
(push) (assert (>= M 1)) (assert (not (inv 1 0 0 0))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not (inv g2 i2 p2 v2))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 0)) (assert (<= i2 issued)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (or (= op 1) (= op 2))) (assert (< token issued)) (check-sat) (pop)
; Final release clears payload even though no successor identity exists.
(push) (assert before) (assert (= phase 1)) (assert (= token g)) (assert (= g M)) (assert (= op 1)) (assert (not enabled)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 1)) (assert (= g M)) (assert (or (not (= p2 2)) (not (= v2 0)) (not (= g2 M)))) (check-sat) (pop)
(push) (assert before) (assert (= phase 2)) (assert enabled) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (< g2 g)) (check-sat) (pop)
; Counterexamples to requeueing the last generation and retaining its payload.
(push) (assert before) (assert enabled) (assert (= op 1)) (assert (= g M)) (assert (not (inv g issued 0 0))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 1)) (assert (= g M)) (assert (not (= payload 0))) (assert (not (inv g issued 2 payload))) (check-sat) (pop)
; Nonvacuity: final release, ordinary release, issue and write.
(push) (assert before) (assert enabled) (assert (= op 1)) (assert (= g M)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 1)) (assert (< g M)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 0)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 2)) (check-sat) (pop)
