; HOST ONLY: inductive construction of a two-word constant membership mask.
(set-logic QF_BV)
(declare-const low (_ BitVec 64))
(declare-const high (_ BitVec 64))
(declare-const label (_ BitVec 64))
(declare-const probe (_ BitVec 64))
(define-fun one () (_ BitVec 64) (_ bv1 64))
(define-fun bit ((v (_ BitVec 64))) (_ BitVec 64) (bvshl one (bvand v (_ bv63 64))))
(define-fun get ((l (_ BitVec 64)) (h (_ BitVec 64)) (v (_ BitVec 64))) Bool
  (and (bvult v (_ bv128 64)) (distinct (bvand (ite (bvult v (_ bv64 64)) l h) (bit v)) (_ bv0 64))))
(define-fun valid () Bool (bvult label (_ bv128 64)))
(define-fun nl () (_ BitVec 64) (ite (and valid (bvult label (_ bv64 64))) (bvor low (bit label)) low))
(define-fun nh () (_ BitVec 64) (ite (and valid (bvuge label (_ bv64 64))) (bvor high (bit label)) high))
; Empty initial mask represents the empty set.
(push) (assert (get (_ bv0 64) (_ bv0 64) probe)) (check-sat) (pop)
; An admitted insertion is exactly set union, for arbitrary old bits and probe.
(push) (assert valid) (assert (distinct (get nl nh probe) (or (get low high probe) (= probe label)))) (check-sat) (pop)
; Refused insertion leaves both words unchanged.
(push) (assert (not valid)) (assert (or (distinct nl low) (distinct nh high))) (check-sat) (pop)
; An already-present bit is idempotent (not source-level duplicate admission).
(push) (assert valid) (assert (get low high label)) (assert (or (distinct nl low) (distinct nh high))) (check-sat) (pop)
; Fault control: choose low word for a high offset.
(push) (assert valid) (assert (bvuge label (_ bv64 64))) (assert (distinct (get (bvor low (bit label)) high probe) (or (get low high probe) (= probe label)))) (check-sat) (pop)
; Fault control: replace, rather than union with, the selected low word.
(push) (assert (bvult label (_ bv64 64))) (assert (distinct (get (bit label) high probe) (or (get low high probe) (= probe label)))) (check-sat) (pop)
