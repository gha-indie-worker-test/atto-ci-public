; Full-width pointwise sibling borrow occupancy, abstract same-place region masks.
; No dynamic issuance, field disjointness, CFG or compiler refinement.
(set-logic QF_BV)
(declare-const parent (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const parentWrite Bool)
(declare-const aWrite Bool)
(declare-const bWrite Bool)
(declare-const point (_ BitVec 64))
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun mask () (_ BitVec 64) (bvshl #x0000000000000001 point))
(define-fun at ((r (_ BitVec 64))) Bool (not (= (bvand r mask) zero)))
(define-fun contained () Bool (= (bvand (bvor a b) (bvnot parent)) zero))
(define-fun authority () Bool (or parentWrite (and (or (not aWrite) (= a zero)) (or (not bWrite) (= b zero)))))
(define-fun compatible () Bool (or (= (bvand a b) zero) (and (not aWrite) (not bWrite))))
(define-fun admit () Bool (and contained authority compatible))
(define-fun ap () Bool (at a))
(define-fun bp () Bool (at b))
(define-fun pp () Bool (at parent))
(define-fun point-valid () Bool (and (or pp (and (not ap) (not bp))) (or parentWrite (and (not (and ap aWrite)) (not (and bp bWrite)))) (not (and ap bp (or aWrite bWrite)))))
(assert (bvult point #x0000000000000040))
; Admission implies every arbitrary point is legal.
(push)(assert admit)(assert (not point-valid))(check-sat)(pop)
; No overlapping active writer and sibling.
(push)(assert admit)(assert ap)(assert bp)(assert (or aWrite bWrite))(check-sat)(pop)
; No active writer from a shared parent.
(push)(assert admit)(assert (not parentWrite))(assert (or (and ap aWrite) (and bp bWrite)))(check-sat)(pop)
; No live child outside parent.
(push)(assert admit)(assert (not pp))(assert (or ap bp))(check-sat)(pop)
; Positive shared-read overlap is feasible.
(push)(assert admit)(assert ap)(assert bp)(assert (not aWrite))(assert (not bWrite))(check-sat)(pop)
; Mutant ignores writer overlap.
(push)(assert contained)(assert authority)(assert (not compatible))(assert ap)(assert bp)(check-sat)(pop)
; Mutant ignores shared parent authority.
(push)(assert contained)(assert compatible)(assert (not authority))(assert (not parentWrite))(assert (or (and ap aWrite) (and bp bWrite)))(check-sat)(pop)
; Mutant ignores containment.
(push)(assert authority)(assert compatible)(assert (not contained))(assert (not pp))(assert (or ap bp))(check-sat)(pop)
