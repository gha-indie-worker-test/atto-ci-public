; Bounded 3-node, one-value synchronous closure and path oracle.
; Local 128-bit transfer monotonicity. Not a compiled implementation proof.
(set-logic QF_BV)
(define-fun subset ((x (_ BitVec 128)) (y (_ BitVec 128))) Bool (= (bvand x y) x))
(define-fun transfer ((u (_ BitVec 128)) (d (_ BitVec 128)) (o (_ BitVec 128))) (_ BitVec 128) (bvor u (bvand o (bvnot d))))
(declare-const u (_ BitVec 128))
(declare-const d (_ BitVec 128))
(declare-const a (_ BitVec 128))
(declare-const b (_ BitVec 128))
; 1: monotone transfer
(push)(assert (subset a b))(assert (not (subset (transfer u d a) (transfer u d b))))(check-sat)(pop)
; 2: transfer preserves local upward-exposed uses
(push)(assert (not (subset u (transfer u d a))))(check-sat)(pop)
; 3: every live outgoing bit not killed remains live in
(push)(assert (not (subset (bvand a (bvnot d)) (transfer u d a))))(check-sat)(pop)
; 4: no spurious input bits outside use and surviving out
(push)(assert (not (subset (transfer u d a) (bvor u (bvand a (bvnot d))))))(check-sat)(pop)
(declare-const g0 Bool)(declare-const g1 Bool)(declare-const g2 Bool)
; Effective directed traversal edges: actual CFG edge AND NOT source kill.
; g is local upward-exposed use OR non-killed outgoing phi operand.
(declare-const e01 Bool)(declare-const e02 Bool)
(declare-const e10 Bool)(declare-const e12 Bool)
(declare-const e20 Bool)(declare-const e21 Bool)
; Self edges cannot add a new bit to the least fixed point.
(define-fun f0 ((x0 Bool)(x1 Bool)(x2 Bool)) Bool (or g0 (and e01 x1) (and e02 x2)))
(define-fun f1 ((x0 Bool)(x1 Bool)(x2 Bool)) Bool (or g1 (and e10 x0) (and e12 x2)))
(define-fun f2 ((x0 Bool)(x1 Bool)(x2 Bool)) Bool (or g2 (and e20 x0) (and e21 x1)))
(define-fun l20 () Bool (f0 g0 g1 g2))
(define-fun l21 () Bool (f1 g0 g1 g2))
(define-fun l22 () Bool (f2 g0 g1 g2))
(define-fun l30 () Bool (f0 l20 l21 l22))
(define-fun l31 () Bool (f1 l20 l21 l22))
(define-fun l32 () Bool (f2 l20 l21 l22))
(define-fun p0 () Bool (or g0 (and e01 g1) (and e02 g2) (and e01 e12 g2) (and e02 e21 g1)))
(define-fun p1 () Bool (or g1 (and e10 g0) (and e12 g2) (and e10 e02 g2) (and e12 e20 g0)))
(define-fun p2 () Bool (or g2 (and e20 g0) (and e21 g1) (and e20 e01 g1) (and e21 e10 g0)))
; 5: closure after 3 synchronous applications
(push)(assert (or (xor l30 (f0 l30 l31 l32)) (xor l31 (f1 l30 l31 l32)) (xor l32 (f2 l30 l31 l32))))(check-sat)(pop)
; 6: exact agreement with independent simple path enumeration
(push)(assert (or (xor l30 p0) (xor l31 p1) (xor l32 p2)))(check-sat)(pop)
; 7: every fixed point contains the bottom-reachable solution
(declare-const x0 Bool)(declare-const x1 Bool)(declare-const x2 Bool)
(push)(assert (= x0 (f0 x0 x1 x2)))(assert (= x1 (f1 x0 x1 x2)))(assert (= x2 (f2 x0 x1 x2)))(assert (or (and l30 (not x0)) (and l31 (not x1)) (and l32 (not x2))))(check-sat)(pop)
; 8: negative control: a path of length two may be required
(push)(assert (and l30 (not l20)))(check-sat)(pop)
; 9: negative control: arbitrary fixed point is not necessarily least
(push)(assert (= x0 (f0 x0 x1 x2)))(assert (= x1 (f1 x0 x1 x2)))(assert (= x2 (f2 x0 x1 x2)))(assert (and x0 (not l30)))(check-sat)(pop)
