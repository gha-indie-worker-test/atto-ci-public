(set-logic QF_BV)
(declare-const n (_ BitVec 64))
(declare-const i (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const x (_ BitVec 64))
(declare-const y (_ BitVec 64))
(declare-const z (_ BitVec 64))
(define-fun valid () Bool (bvule n (_ bv64 64)))
(define-fun phase ((j (_ BitVec 64))) (_ BitVec 64) (bvurem j (_ bv3 64)))
(define-fun rx ((j (_ BitVec 64))) (_ BitVec 64) (ite (= (phase j) (_ bv0 64)) a (ite (= (phase j) (_ bv1 64)) b c)))
(define-fun ry ((j (_ BitVec 64))) (_ BitVec 64) (ite (= (phase j) (_ bv0 64)) b (ite (= (phase j) (_ bv1 64)) c a)))
(define-fun rz ((j (_ BitVec 64))) (_ BitVec 64) (ite (= (phase j) (_ bv0 64)) c (ite (= (phase j) (_ bv1 64)) a b)))
(define-fun next () (_ BitVec 64) (bvadd i (_ bv1 64)))
(define-fun inv () Bool (and (= x (rx i)) (= y (ry i)) (= z (rz i))))
; Entry invariant.
(push)(assert (or (distinct (rx (_ bv0 64)) a) (distinct (ry (_ bv0 64)) b) (distinct (rz (_ bv0 64)) c)))(check-sat)(pop)
; Bound and strict progress, no wrap.
(push)(assert valid)(assert (bvult i n))(assert (or (bvugt next n) (bvule next i)))(check-sat)(pop)
; Simultaneous updates preserve the rotation invariant.
(push)(assert valid)(assert (bvult i n))(assert inv)(assert (or (distinct y (rx next)) (distinct z (ry next)) (distinct x (rz next))))(check-sat)(pop)
; At exit, invariant gives the exact rotation after n steps.
(push)(assert valid)(assert (bvule i n))(assert (not (bvult i n)))(assert inv)(assert (or (distinct x (rx n)) (distinct y (ry n)) (distinct z (rz n))))(check-sat)(pop)
; Negative signed counts are rejected by the unsigned bound.
(push)(assert (bvslt n (_ bv0 64)))(assert valid)(check-sat)(pop)
; Sequential update can violate the invariant.
(push)(assert valid)(assert (bvult i n))(assert inv)(assert (distinct y (rz next)))(check-sat)(pop)
; Extra iteration can differ from exact rotation.
(push)(assert valid)(assert (distinct (rx n) (rx (bvadd n (_ bv1 64)))))(check-sat)(pop)
