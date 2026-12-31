(set-logic QF_AUFBV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const sub Bool)
(declare-const m (Array (_ BitVec 8) (_ BitVec 64)))
(declare-const dst (_ BitVec 8))
(declare-const probe (_ BitVec 8))
(define-fun r () (_ BitVec 64) (ite sub (bvsub a b) (bvadd a b)))
(define-fun wide () (_ BitVec 65) (ite sub (bvsub ((_ sign_extend 1) a) ((_ sign_extend 1) b)) (bvadd ((_ sign_extend 1) a) ((_ sign_extend 1) b))))
(define-fun overflow () Bool (distinct wide ((_ sign_extend 1) r)))
(define-fun signcheck () Bool (bvslt (ite sub (bvand (bvxor a b) (bvxor a r)) (bvand (bvxor a r) (bvxor b r))) (_ bv0 64)))
(define-fun out () (Array (_ BitVec 8) (_ BitVec 64)) (ite signcheck m (store m dst r)))
; Addition and subtraction predicates agree with exact signed 65-bit arithmetic.
(push)(assert (not sub))(assert (distinct signcheck overflow))(check-sat)(pop)
(push)(assert sub)(assert (distinct signcheck overflow))(check-sat)(pop)
; Commit on success is exact, reject preserves the entire abstract state.
(push)(assert (not overflow))(assert (distinct ((_ sign_extend 1) (select out dst)) wide))(check-sat)(pop)
(push)(assert overflow)(assert (distinct out m))(check-sat)(pop)
(push)(assert (distinct probe dst))(assert (distinct (select out probe) (select m probe)))(check-sat)(pop)
; Negative controls: unchecked overflow and clearing a rejected output.
(push)(assert overflow)(assert (distinct (store m dst r) m))(check-sat)(pop)
(push)(assert overflow)(assert (distinct (select m dst) (_ bv0 64)))(assert (distinct (store m dst (_ bv0 64)) m))(check-sat)(pop)
; Wrong sign predicate on subtraction can disagree.
(push)(assert sub)(assert (distinct (bvslt (bvand (bvxor a r) (bvxor b r)) (_ bv0 64)) overflow))(check-sat)(pop)
