; Reference: unsigned magnitude extraction from signed i64, including MIN.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(define-fun neg () Bool (bvslt x (_ bv0 64)))
(define-fun mag () (_ BitVec 64) (ite neg (bvneg x) x))
(define-fun wide () (_ BitVec 65) ((_ sign_extend 1) x))
(define-fun exact () (_ BitVec 65) (ite neg (bvneg wide) wide))
; Zero extension of unsigned magnitude equals mathematical magnitude.
(push)
(assert (distinct ((_ zero_extend 1) mag) exact))
(check-sat)
(pop)
; Magnitude is bounded by sign-specific signed limits.
(push)
(assert (bvugt mag (ite neg #x8000000000000000 #x7fffffffffffffff)))
(check-sat)
(pop)
; Original bit pattern is recovered from magnitude and sign.
(push)
(assert (distinct x (ite neg (bvneg mag) mag)))
(check-sat)
(pop)
; The high magnitude bit occurs exactly for signed MIN.
(push)
(assert (distinct (= ((_ extract 63 63) mag) #b1) (= x #x8000000000000000)))
(check-sat)
(pop)
; Magnitude is zero exactly for zero input.
(push)
(assert (distinct (= mag (_ bv0 64)) (= x (_ bv0 64))))
(check-sat)
(pop)
; Mutant: signed extension of the unsigned magnitude.
(push)
(assert (distinct ((_ sign_extend 1) mag) exact))
(check-sat)
(pop)
; Mutant: a signed nonnegative check rejects MIN magnitude.
(push)
(assert (bvslt mag (_ bv0 64)))
(check-sat)
(pop)
; Mutant: complement without adding one.
(push)
(assert neg)
(assert (distinct ((_ zero_extend 1) (bvnot x)) exact))
(check-sat)
(pop)
