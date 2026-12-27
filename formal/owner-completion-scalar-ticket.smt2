; Exact 64-bit encoding and field extraction of trusted Java scalar tickets.
; Proves bit-level identity properties, not caller provenance or runtime refinement.
(set-logic QF_BV)
(declare-const d (_ BitVec 20))
(declare-const g (_ BitVec 28))
(declare-const s (_ BitVec 16))
(declare-const d2 (_ BitVec 20))
(declare-const g2 (_ BitVec 28))
(declare-const s2 (_ BitVec 16))
(define-fun enc ((D (_ BitVec 20))(G (_ BitVec 28))(S (_ BitVec 16))) (_ BitVec 64)
  (bvor (bvshl ((_ zero_extend 44) D) (_ bv44 64))
        (bvor (bvshl ((_ zero_extend 36) G) (_ bv16 64)) ((_ zero_extend 48) S))))
(define-fun t () (_ BitVec 64) (enc d g s))
(define-fun t2 () (_ BitVec 64) (enc d2 g2 s2))
; Field roundtrips, including tickets with the sign bit set.
(push)(assert (not (= (bvlshr t (_ bv44 64)) ((_ zero_extend 44) d))))(check-sat)(pop)
(push)(assert (not (= (bvand (bvlshr t (_ bv16 64)) #x000000000fffffff) ((_ zero_extend 36) g))))(check-sat)(pop)
(push)(assert (not (= (bvand t #x000000000000ffff) ((_ zero_extend 48) s))))(check-sat)(pop)
; Nonzero valid tickets; independent rejection of foreign, stale or wrong-slot identity.
(push)(assert (not (= d (_ bv0 20))))(assert (not (= g (_ bv0 28))))(assert (= t (_ bv0 64)))(check-sat)(pop)
(push)(assert (not (= d d2)))(assert (= t t2))(check-sat)(pop)
(push)(assert (not (= g g2)))(assert (= t t2))(check-sat)(pop)
(push)(assert (not (= s s2)))(assert (= t t2))(check-sat)(pop)
; Saturating generation rule: a reusable generation has a strictly larger successor.
(push)(assert (bvult g (_ bv268435455 28)))(assert (not (bvugt (bvadd g (_ bv1 28)) g)))(check-sat)(pop)
; Negative controls: each truncated field can collide, signed shift can misdecode.
(push)(assert (not (= d d2)))(assert (= ((_ extract 18 0) d) ((_ extract 18 0) d2)))(assert (= g g2))(assert (= s s2))(check-sat)(pop)
(push)(assert (not (= g g2)))(assert (= ((_ extract 26 0) g) ((_ extract 26 0) g2)))(assert (= d d2))(assert (= s s2))(check-sat)(pop)
(push)(assert (not (= s s2)))(assert (= ((_ extract 14 0) s) ((_ extract 14 0) s2)))(assert (= d d2))(assert (= g g2))(check-sat)(pop)
(push)(assert (not (= (bvashr t (_ bv44 64)) ((_ zero_extend 44) d))))(check-sat)(pop)
