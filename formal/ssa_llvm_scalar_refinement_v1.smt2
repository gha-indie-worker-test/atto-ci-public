(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const cond (_ BitVec 1))
(declare-const ba (_ BitVec 1))
(declare-const bb (_ BitVec 1))
(define-fun selected64 () (_ BitVec 64) (ite (= cond #b1) a b))
(define-fun selected1 () (_ BitVec 1) (ite (= cond #b1) ba bb))
(define-fun returned () (_ BitVec 64) ((_ zero_extend 63) selected1))
; add without overflow flags implements exact bitvector copy.
(push)(assert (distinct (bvadd (_ bv0 64) a) a))(check-sat)(pop)
(push)(assert (distinct (bvadd #b0 ba) ba))(check-sat)(pop)
; Both types select the same predecessor; Boolean return is canonical.
(push)(assert (= cond #b1))(assert (distinct selected64 a))(check-sat)(pop)
(push)(assert (= cond #b0))(assert (distinct selected64 b))(check-sat)(pop)
(push)(assert (not (or (= returned (_ bv0 64)) (= returned (_ bv1 64)))))(check-sat)(pop)
; Zero extension distributes over the predecessor selection.
(push)(assert (distinct returned (ite (= cond #b1) ((_ zero_extend 63) ba) ((_ zero_extend 63) bb))))(check-sat)(pop)
; Negative control: sign-extending true gives all ones, not canonical 1.
(push)(assert (= selected1 #b1))(assert (distinct ((_ sign_extend 63) selected1) returned))(check-sat)(pop)
; Negative control: replace selected PHI payload with zero.
(push)(assert (distinct selected64 (_ bv0 64)))(check-sat)(pop)
