; Abstract scalar replacement of an initialized two-field readonly object.
; Excludes identity observation, alias mutation, escape, and allocation effects.
; Checked signed i64 add/sub observables: trap or value, with source order fixed.
(set-logic QF_AUFBV)
(declare-const initial (Array (_ BitVec 1) (_ BitVec 64)))
(declare-const f0 (_ BitVec 64))
(declare-const f1 (_ BitVec 64))
(declare-const left (_ BitVec 1))
(declare-const right (_ BitVec 1))
(declare-const subtract Bool)
(define-fun object () (Array (_ BitVec 1) (_ BitVec 64))
  (store (store initial #b0 f0) #b1 f1))
(define-fun memory-left () (_ BitVec 64) (select object left))
(define-fun memory-right () (_ BitVec 64) (select object right))
(define-fun scalar-left () (_ BitVec 64) (ite (= left #b0) f0 f1))
(define-fun scalar-right () (_ BitVec 64) (ite (= right #b0) f0 f1))
(define-fun wide ((a (_ BitVec 64)) (b (_ BitVec 64))) (_ BitVec 65)
  (ite subtract
    (bvsub ((_ sign_extend 1) a) ((_ sign_extend 1) b))
    (bvadd ((_ sign_extend 1) a) ((_ sign_extend 1) b))))
(define-fun overflow ((v (_ BitVec 65))) Bool
  (not (= v ((_ sign_extend 1) ((_ extract 63 0) v)))))
(define-fun m () (_ BitVec 65) (wide memory-left memory-right))
(define-fun s () (_ BitVec 65) (wide scalar-left scalar-right))
; 1: Both field reads match the scalar representation for arbitrary input.
(push) (assert (or (not (= memory-left scalar-left)) (not (= memory-right scalar-right))))
(check-sat) (pop)
; 2: Checked arithmetic traps agree.
(push) (assert (not (= (overflow m) (overflow s)))) (check-sat) (pop)
; 3: When no trap occurs, the returned i64 values agree.
(push) (assert (not (overflow m))) (assert (not (overflow s)))
(assert (not (= ((_ extract 63 0) m) ((_ extract 63 0) s))))
(check-sat) (pop)
; 4: An unchanged source read repeated at both operands is still identical.
(push) (assert (= left right)) (assert (not (= memory-left scalar-right)))
(check-sat) (pop)
; 5: Mutation control: swapped field selection changes the observable value.
(push) (assert (= left #b0)) (assert (not (= memory-left f1))) (check-sat) (pop)
; 6: Mutation control: exchanging subtraction operands changes the result.
(push) (assert subtract) (assert (not (overflow m)))
(assert (not (overflow (wide scalar-right scalar-left))))
(assert (not (= m (wide scalar-right scalar-left)))) (check-sat) (pop)
; 7: Mutation control: replacing checked arithmetic with wrapping loses a trap.
(push) (assert (overflow m)) (check-sat) (pop)
