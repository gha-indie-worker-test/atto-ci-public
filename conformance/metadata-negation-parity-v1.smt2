(set-logic QF_BV)
; Abstract cross-target signed i64 checked negation.
; Compare minimum-value guard to widened signed arithmetic, not emitted code.
(declare-const x (_ BitVec 64))
(define-fun min64 () (_ BitVec 64) #x8000000000000000)
(define-fun neg64 () (_ BitVec 64) (bvneg x))
(define-fun exact-neg () (_ BitVec 65) (bvneg ((_ sign_extend 1) x)))
(define-fun guard-trap () Bool (= x min64))
(define-fun wide-trap () Bool (distinct exact-neg ((_ sign_extend 1) neg64)))
; Different overflow detection algorithms agree on all 64-bit operands.
(push)
(assert (distinct guard-trap wide-trap))
(check-sat)
(pop)
; If admitted, negation is exact, including signed boundaries.
(push)
(assert (and (not guard-trap) (distinct exact-neg ((_ sign_extend 1) neg64))))
(check-sat)
(pop)
; A successfully negated value is itself safe to negate.
(push)
(assert (and (not guard-trap) (= neg64 min64)))
(check-sat)
(pop)
; The sum of original and successful negation equals zero in widened space.
(push)
(assert (and (not guard-trap) (distinct (bvadd ((_ sign_extend 1) x) ((_ sign_extend 1) neg64)) (_ bv0 65))))
(check-sat)
(pop)
; Sensitivity: wrapping negation or cancellation of a double-negation trap.
(push)
(assert wide-trap)
(check-sat)
(pop)
(push)
(assert (and guard-trap (= (bvneg neg64) x)))
(check-sat)
(pop)
