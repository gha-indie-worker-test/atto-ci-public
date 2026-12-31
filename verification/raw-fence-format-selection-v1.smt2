; Abstract finite choice proof: slot 3*(count-1)+quoteIndex, 96 slots.
; blocked is assumed to encode maximal quote/pipe runs exactly.
; This proves selection arithmetic, not scanner-to-bitmap refinement.
(set-logic QF_BV)
(declare-const blocked (_ BitVec 96))
(define-fun zero () (_ BitVec 96) (_ bv0 96))
(define-fun one () (_ BitVec 96) (_ bv1 96))
(define-fun free () (_ BitVec 96) (bvnot blocked))
(define-fun chosen () (_ BitVec 96) (bvand free (bvneg free)))
; Failure iff every candidate collides.
(push)
(assert (distinct (= chosen zero) (= free zero)))
(check-sat)
(pop)
; Selection is one-hot whenever there is a free candidate.
(push)
(assert (distinct free zero))
(assert (or (= chosen zero) (distinct (bvand chosen (bvsub chosen one)) zero)))
(check-sat)
(pop)
; Chosen candidate is unblocked.
(push)
(assert (distinct (bvand chosen blocked) zero))
(check-sat)
(pop)
; No earlier candidate is free when a candidate is selected.
(push)
(assert (distinct free zero))
(assert (distinct (bvand free (bvsub chosen one)) zero))
(check-sat)
(pop)
; Control: a fixed first-slot encoder can choose a blocked candidate.
(push)
(assert (distinct free zero))
(assert (distinct (bvand one blocked) zero))
(check-sat)
(pop)
; Control: arbitrary free selection may be nonminimal.
(push)
(declare-const arbitrary (_ BitVec 96))
(assert (distinct arbitrary zero))
(assert (= (bvand arbitrary (bvsub arbitrary one)) zero))
(assert (= (bvand arbitrary blocked) zero))
(assert (distinct (bvand free (bvsub arbitrary one)) zero))
(check-sat)
(pop)
