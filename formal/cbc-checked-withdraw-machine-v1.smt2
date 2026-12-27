; Machine arithmetic translation model: signed i64 subtraction.
; Not actual compiler-output translation validation.
(set-logic QF_BV)
(declare-const b (_ BitVec 64))
(declare-const a (_ BitVec 64))
(define-fun zero () (_ BitVec 64) (_ bv0 64))
(define-fun pre () Bool (and (bvsge b zero) (bvsge a zero) (bvsle a b)))
(define-fun r () (_ BitVec 64) (bvsub b a))
(define-fun wide () (_ BitVec 65) (bvsub ((_ sign_extend 1) b) ((_ sign_extend 1) a)))
; A nonvacuous machine precondition.
(push)
(assert pre)
(check-sat)
(pop)
; No wraparound: signed extension of actual result equals wide result.
(push)
(assert pre)
(assert (not (= ((_ sign_extend 1) r) wide)))
(check-sat)
(pop)
; No negative result.
(push)
(assert pre)
(assert (bvslt r zero))
(check-sat)
(pop)
; Addition mutation is observably different for some admitted inputs.
(push)
(assert pre)
(assert (not (= (bvadd b a) r)))
(check-sat)
(pop)
; Negative amount without refinement allows signed subtraction wraparound.
(push)
(assert (and (bvsge b zero) (bvsle a b)))
(assert (not (= ((_ sign_extend 1) r) wide)))
(check-sat)
(pop)
