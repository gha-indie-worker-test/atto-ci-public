; Abstract dead-initializer elimination in checked signed i64 arithmetic.
; Assumes pure operands, no observable allocation/identity and sequential evaluation.
(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const answer (_ BitVec 64))
(declare-const subtract Bool)
(declare-const later-trap Bool)
(define-fun wide () (_ BitVec 65)
  (ite subtract
    (bvsub ((_ sign_extend 1) a) ((_ sign_extend 1) b))
    (bvadd ((_ sign_extend 1) a) ((_ sign_extend 1) b))))
(define-fun init-trap () Bool
  (not (= wide ((_ sign_extend 1) ((_ extract 63 0) wide)))))
; 0 = value, 1 = initializer trap, 2 = subsequent trap.
(define-fun original () (_ BitVec 2)
  (ite init-trap #b01 (ite later-trap #b10 #b00)))
(define-fun eliminated () (_ BitVec 2)
  (ite later-trap #b10 #b00))
; Proved nontrapping initializers may be eliminated.
(push) (assert (not init-trap)) (assert (not (= original eliminated)))
(check-sat) (pop)
; Return value is unchanged when both executions produce a value.
(define-fun before-value () (_ BitVec 64) (ite (= original #b00) answer (_ bv0 64)))
(define-fun after-value () (_ BitVec 64) (ite (= eliminated #b00) answer (_ bv0 64)))
(push) (assert (not init-trap)) (assert (not (= before-value after-value)))
(check-sat) (pop)
; Both trap kind and order must be retained if the initializer traps.
(push) (assert init-trap) (assert (not (= original #b01)))
(check-sat) (pop)
; The nontrapping precondition is necessary: unguarded elimination can change a trap into a value.
(push) (assert init-trap) (assert (not later-trap)) (assert (not (= original eliminated)))
(check-sat) (pop)
; A later trap does not justify deleting an earlier distinguishable trap.
(push) (assert init-trap) (assert later-trap) (assert (not (= original eliminated)))
(check-sat) (pop)
