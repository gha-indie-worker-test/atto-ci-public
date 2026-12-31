; Negate the safety and completeness of the native unsigned access guard.
(set-logic QF_BV)
(declare-const addr (_ BitVec 32))
(define-fun allowed () Bool (bvule addr (_ bv252 32)))
(define-fun wide () (_ BitVec 33) ((_ zero_extend 1) addr))
(define-fun end-exclusive () (_ BitVec 33) (bvadd wide (_ bv4 33)))
(define-fun fits () Bool (bvule end-exclusive (_ bv256 33)))
; In particular, wrapping large addresses must never pass.
(assert (or (distinct allowed fits)
            (and allowed (bvult (bvadd addr (_ bv3 32)) addr))
            (and allowed (bvugt (bvadd addr (_ bv3 32)) (_ bv255 32)))))
(check-sat)
