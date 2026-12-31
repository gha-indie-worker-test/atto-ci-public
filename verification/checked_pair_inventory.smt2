; Seven-producer scoped gate; equality is abstract graph equality, not attestation.
(set-logic QF_BV)
(declare-const graphs (_ BitVec 7))
(declare-const receipts (_ BitVec 7))
(declare-const valid_digests (_ BitVec 7))
; Finite abstraction: four graph equivalence classes, expected class 0.
(declare-const g0 (_ BitVec 2))
(declare-const g1 (_ BitVec 2))
(declare-const g2 (_ BitVec 2))
(declare-const g3 (_ BitVec 2))
(declare-const g4 (_ BitVec 2))
(declare-const g5 (_ BitVec 2))
(declare-const g6 (_ BitVec 2))
(define-fun agree () Bool (and (= g0 g1) (= g0 g2) (= g0 g3) (= g0 g4) (= g0 g5) (= g0 g6)))
(define-fun complete () Bool (= graphs #b1111111))
(define-fun bound () Bool (= receipts #b1111111))
(define-fun digests () Bool (= valid_digests #b1111111))
(define-fun correct () Bool (and (= g0 #b00) (= g1 #b00) (= g2 #b00) (= g3 #b00) (= g4 #b00) (= g5 #b00) (= g6 #b00)))
(define-fun qualifies () Bool (and complete bound digests correct))
(push) (assert qualifies) (assert (not complete)) (check-sat) (pop)
(push) (assert qualifies) (assert (not bound)) (check-sat) (pop)
(push) (assert qualifies) (assert (not digests)) (check-sat) (pop)
(push) (assert qualifies) (assert (not correct)) (check-sat) (pop)
; Negative control: no independent oracle, all seven agree on a wrong graph.
(push) (assert complete) (assert bound) (assert digests) (assert agree) (assert (not correct)) (check-sat) (pop)
; Negative control: remove receipt inventory requirement.
(push) (assert complete) (assert digests) (assert correct) (assert (not bound)) (check-sat) (pop)
; Positive witness.
(push) (assert qualifies) (check-sat) (pop)
