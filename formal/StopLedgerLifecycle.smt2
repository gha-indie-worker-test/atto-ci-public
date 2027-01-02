; Serialized per-child .NET STOP model; valid identity and trusted facts assumed.
; 0 active, 1 finalized, 2 reserved, 3 invoked, 4 applied, 5 uncertain, 6 stopped.
(set-logic QF_LIA)
(declare-const s Int)
(declare-const e Int)
(declare-const t Int)
(declare-const exact Bool)
(define-fun valid ((x Int)) Bool (and (<= 0 x) (<= x 6)))
(define-fun step ((x Int) (a Int)) Int
  (ite (and (= x 0) (= a 0)) 1
  (ite (and (= x 1) (= a 1)) 2
  (ite (and (= x 2) (= a 2) exact) 3
  (ite (and (= x 3) (= a 3) exact) 4
  (ite (and (or (= x 3) (= x 5)) (= a 4) exact) 5
  (ite (and (= x 4) (= a 5) exact) 6
  (ite (and (or (= x 4) (= x 5)) (= a 6) exact) 6 (- 1)))))))))
(define-fun next ((x Int) (a Int)) Int (ite (= (step x a) (- 1)) x (step x a)))
(define-fun live ((x Int)) Bool (and (<= 2 x) (<= x 5)))
; Independent event relation, includes idempotent uncertain classification.
(define-fun admitted ((x Int) (a Int) (y Int)) Bool
  (or (and (= x 0) (= a 0) (= y 1)) (and (= x 1) (= a 1) (= y 2))
      (and exact (or (and (= x 2) (= a 2) (= y 3))
      (and (= x 3) (= a 3) (= y 4))
      (and (or (= x 3) (= x 5)) (= a 4) (= y 5))
      (and (= x 4) (= a 5) (= y 6))
      (and (or (= x 4) (= x 5)) (= a 6) (= y 6))))))
; 1 correspondence; 2 closure; 3 progress except explicit idempotence.
(push) (assert (valid s)) (assert (valid t)) (assert (xor (= (step s e) t) (admitted s e t))) (check-sat) (pop)
(push) (assert (valid s)) (assert (not (valid (next s e)))) (check-sat) (pop)
(push) (assert (valid s)) (assert (>= (step s e) 0)) (assert (<= (step s e) s)) (assert (not (and (= s 5) (= e 4)))) (check-sat) (pop)
; 4 terminal absorption; 5 receipt consumption; 6 wrong-ticket stutter.
(push) (assert (= s 6)) (assert (distinct (next s e) s)) (check-sat) (pop)
(push) (assert (live s)) (assert (= (step s e) 6)) (assert (live (next s e))) (check-sat) (pop)
(push) (assert (live s)) (assert (not exact)) (assert (distinct (next s e) s)) (check-sat) (pop)
; 7 no new stopped without applied/uncertain and matching ticket.
(push) (assert (valid s)) (assert (distinct s 6)) (assert (= (next s e) 6)) (assert (not (and exact (or (= s 4) (= s 5))))) (check-sat) (pop)
; 8: no new applied classification without invocation.
(push) (assert (valid s)) (assert (= (step s e) 4)) (assert (distinct s 3)) (check-sat) (pop)
; SAT controls: independent witness of uncertain retry, reconciliation and mismatch
; with a shared drain gate whose quarantine is absorbing and refunds only confirmed.
(push) (assert exact) (assert (= (step 5 4) 5)) (check-sat) (pop)
(push) (assert exact) (assert (= (step 5 6) 6)) (check-sat) (pop)
; An omitted exact-ticket guard would admit an invalid acknowledgement.
(push) (assert (not exact)) (assert (= s 4)) (assert (= e 5)) (assert (distinct (step s e) 6)) (check-sat) (pop)
; An omitted invocation guard would admit applied from reserved.
(push) (assert exact) (assert (= s 2)) (assert (= e 3)) (assert (distinct (step s e) 4)) (check-sat) (pop)
