; Source-only checked i64 model; candidate portable classifications.
; A left operand is evaluated before its enclosing operation.
; Expected: unsat unsat unsat sat sat sat.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(define-fun wide ((v (_ BitVec 64))) (_ BitVec 65) ((_ sign_extend 1) v))
(define-fun fits ((v (_ BitVec 65))) Bool (= v (wide ((_ extract 63 0) v))))
(define-fun increment () (_ BitVec 65) (bvadd (wide x) (_ bv1 65)))
(define-fun add-ok () Bool (fits increment))
(define-fun decreased () (_ BitVec 65) (bvsub increment (_ bv1 65)))
; Cancellation is only valid under the intermediate representability guard.
(push)
(assert (and add-ok (or (not (fits decreased)) (distinct decreased (wide x)))))
(check-sat)
(pop)
(push)
(assert (xor (not add-ok) (= x #x7fffffffffffffff)))
(check-sat)
(pop)
; Remainder by -1 has value zero, including MIN; no quotient evaluation.
(push)
(assert (distinct (bvsrem x #xffffffffffffffff) (_ bv0 64)))
(check-sat)
(pop)
; Removing the checked intermediate incorrectly succeeds at MAX.
(push)
(assert (not add-ok))
(check-sat)
(pop)
; Successful guarded cancellation is possible.
(push)
(assert (and add-ok (= x (_ bv0 64))))
(check-sat)
(pop)
; MIN remainder succeeds while the mathematical quotient would overflow.
(push)
(assert (= x #x8000000000000000))
(assert (not (fits (bvneg (wide x)))))
(assert (= (bvsrem x #xffffffffffffffff) (_ bv0 64)))
(check-sat)
(pop)
