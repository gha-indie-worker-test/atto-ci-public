; Local inductive obligations for a restricted one-identity temporal must analysis.
; Normal successor only; failed guards exit. Actual capability: 0,1(read),3(write).
; Authentication, fixed object/range/type, affine identity, no rebound are premises.
; No production MIR or native memory model refinement asserted.
(set-logic QF_BV)
(define-fun valid ((m (_ BitVec 2))) Bool (or (= m #b00) (= m #b01) (= m #b11)))
(define-fun subset ((m (_ BitVec 2)) (a (_ BitVec 2))) Bool (= (bvand m a) m))
(declare-const fact (_ BitVec 2))
(declare-const actual (_ BitVec 2))
(declare-const successor (_ BitVec 2))
(declare-const other (_ BitVec 2))
(declare-const op (_ BitVec 4))
(declare-const open Bool)
; 0 read, 1 write, 2 acquireR, 3 acquireW, 4 release,
; 5 unknown, 6 suspend, 7 stop, 8 pure.
(assert (and (valid fact) (valid actual) (valid successor) (valid other) (bvule op #x8)))
(define-fun normal () Bool
  (ite (= op #x0) (and (distinct actual #b00) (= successor actual))
  (ite (= op #x1) (and (= actual #b11) (= successor actual))
  (ite (= op #x2) (and open (= actual #b00) (= successor #b01))
  (ite (= op #x3) (and open (= actual #b00) (= successor #b11))
  (ite (= op #x4) (= successor #b00)
  (ite (or (= op #x5) (= op #x6)) (or (= successor actual) (= successor #b00))
  (= successor actual))))))))
(define-fun post () (_ BitVec 2)
  (ite (= op #x0) (bvor fact #b01)
  (ite (or (= op #x1) (= op #x3)) #b11
  (ite (= op #x2) #b01
  (ite (or (= op #x4) (= op #x5) (= op #x6)) #b00 fact)))))
; Eight safety obligations; each asks for a counterexample.
(push)(assert (subset fact actual))(assert normal)(assert (not (subset post successor)))(check-sat)(pop)
(push)(assert (not (valid post)))(check-sat)(pop)
(push)(assert (subset fact actual))(assert (= op #x0))(assert (distinct (bvand fact #b01) #b00))(assert (= actual #b00))(check-sat)(pop)
(push)(assert (subset fact actual))(assert (= op #x1))(assert (distinct (bvand fact #b10) #b00))(assert (distinct actual #b11))(check-sat)(pop)
; Meet is valid and subset of either predecessor, hence preserves implication.
(push)(assert (not (valid (bvand fact other))))(check-sat)(pop)
(push)(assert (subset fact actual))(assert (not (subset (bvand fact other) actual)))(check-sat)(pop)
(push)(assert (subset other actual))(assert (not (subset (bvand fact other) actual)))(check-sat)(pop)
(push)(assert (not (subset #b00 actual)))(check-sat)(pop)
; Five mutant witnesses.
; Union at a join allows authority from a different predecessor.
(push)(assert (subset fact actual))(assert (not (subset (bvor fact other) actual)))(check-sat)(pop)
; Retaining after release/suspend can grant dead authority.
(push)(assert (subset fact actual))(assert normal)(assert (= op #x4))(assert (not (subset fact successor)))(check-sat)(pop)
(push)(assert (subset fact actual))(assert normal)(assert (= op #x6))(assert (not (subset fact successor)))(check-sat)(pop)
; Shared acquisition incorrectly establishes write capability.
(push)(assert (subset fact actual))(assert normal)(assert (= op #x2))(assert (not (subset #b11 successor)))(check-sat)(pop)
; Entry initialized optimistically with full authority is unsafe.
(push)(assert (not (subset #b11 actual)))(check-sat)(pop)
