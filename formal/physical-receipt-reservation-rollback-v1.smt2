; Atomic reserve/allocate/publish or rollback, one selected transaction plus aggregate other debt.
; Unbounded integer accounting; physical free and failure notification assumed authenticated.
(set-logic QF_LIA)
(declare-const C Int)
(declare-const q Int)
(declare-const other Int)
(declare-const p Int)
(declare-const d Int)
(declare-const b Int)
(declare-const f Int)
(declare-const P Int)
(declare-const D Int)
(declare-const B Int)
(declare-const F Int)
; phase: 0 idle, 1 charged, 2 allocated, 3 aborting, 4 freed, 5 failed, 6 published.
(define-fun inv ((s Int) (debt Int) (bytes Int) (free Int)) Bool
  (and (> q 0) (>= other 0) (>= C 0) (>= free 0)
       (= (+ free debt other) C) (>= bytes 0) (<= bytes debt)
       (or (and (or (= s 0) (= s 5)) (= debt 0) (= bytes 0))
           (and (or (= s 1) (= s 4)) (= debt q) (= bytes 0))
           (and (or (= s 2) (= s 3) (= s 6)) (= debt q) (= bytes q)))))
(define-fun transition () Bool
  (or (and (= p 0) (>= f q) (= P 1) (= D q) (= B 0) (= F (- f q)))
      (and (= p 1) (= P 2) (= D d) (= B q) (= F f))
      (and (= p 1) (= P 5) (= D 0) (= B 0) (= F (+ f d)))
      (and (= p 2) (= P 6) (= D d) (= B b) (= F f))
      (and (= p 2) (= P 3) (= D d) (= B b) (= F f))
      (and (= p 3) (= P 4) (= D d) (= B 0) (= F f))
      (and (= p 4) (= P 5) (= D 0) (= B 0) (= F (+ f d)))
      (and (= P p) (= D d) (= B b) (= F f))))
(assert (inv p d b f))
; 1: inductive invariant preservation.
(push) (assert transition) (assert (not (inv P D B F))) (check-sat) (pop)
; 2: failure cannot be published with live backing or debt.
(push) (assert transition) (assert (= P 5)) (assert (or (> B 0) (> D 0))) (check-sat) (pop)
; 3: no refund while backing is live.
(push) (assert transition) (assert (> F f)) (assert (> B 0)) (check-sat) (pop)
; 4: abort cannot publish directly.
(push) (assert transition) (assert (= p 3)) (assert (= P 6)) (check-sat) (pop)
; 5: physical free alone cannot refund the charge.
(push) (assert transition) (assert (= p 3)) (assert (= P 4)) (assert (not (= F f))) (check-sat) (pop)
; 6: failed state cannot refund twice.
(push) (assert transition) (assert (= p 5)) (assert (> F f)) (check-sat) (pop)
; 7: publication requires allocated backing.
(push) (assert transition) (assert (= P 6)) (assert (not (= B q))) (check-sat) (pop)
; 8: allocation cannot exceed total capacity with other debt.
(push) (assert transition) (assert (> (+ B other) C)) (check-sat) (pop)
; positive witnesses: failure before allocation, rollback free, refund after free, publish.
(push) (assert transition) (assert (= p 1)) (assert (= P 5)) (check-sat) (pop)
(push) (assert transition) (assert (= p 3)) (assert (= P 4)) (check-sat) (pop)
(push) (assert transition) (assert (= p 4)) (assert (= P 5)) (check-sat) (pop)
(push) (assert transition) (assert (= p 2)) (assert (= P 6)) (check-sat) (pop)
; defective variants: early refund, leak on failure, duplicate refund.
(push) (assert (= p 3)) (assert (= P 4)) (assert (= D 0)) (assert (= B 0)) (assert (= F (+ f d))) (assert (> F f)) (check-sat) (pop)
(push) (assert (= p 2)) (assert (= P 5)) (assert (= D 0)) (assert (= B b)) (assert (= F (+ f d))) (assert (not (inv P D B F))) (check-sat) (pop)
(push) (assert (= p 5)) (assert (= P 5)) (assert (= D 0)) (assert (= B 0)) (assert (= F (+ f q))) (assert (not (inv P D B F))) (check-sat) (pop)
