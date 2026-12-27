; Bounded scalar capture identity oracle (8 activations, 7 captures each).
; This proves properties of the test oracle, not compiler implementation.
(set-logic QF_BV)
(declare-const i (_ BitVec 64))
(declare-const j (_ BitVec 64))
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(define-fun valid ((r (_ BitVec 64)) (c (_ BitVec 64))) Bool
  (and (bvult r (_ bv8 64)) (bvult c (_ bv7 64))))
(define-fun slot ((r (_ BitVec 64)) (c (_ BitVec 64))) (_ BitVec 64)
  (bvadd (bvmul r (_ bv7 64)) c))
(define-fun weight ((r (_ BitVec 64)) (c (_ BitVec 64))) (_ BitVec 64)
  (bvshl (_ bv1 64) (slot r c)))
(assert (and (valid i j) (valid a b)))
; Every slot is at most 55, so signed 64-bit positive weights fit.
(push) (assert (bvugt (slot i j) (_ bv55 64))) (check-sat) (pop)
(push) (assert (bvsle (weight i j) (_ bv0 64))) (check-sat) (pop)
; Distinct coordinates have distinct slot numbers and distinct one-hot values.
(push) (assert (or (distinct i a) (distinct j b))) (assert (= (slot i j) (slot a b))) (check-sat) (pop)
(push) (assert (or (distinct i a) (distinct j b))) (assert (= (weight i j) (weight a b))) (check-sat) (pop)
; Split multiplication in generated guest matches direct one-hot oracle.
(push) (assert (distinct (weight i j) (bvmul (bvshl (_ bv1 64) (bvmul i (_ bv7 64))) (bvshl (_ bv1 64) j)))) (check-sat) (pop)
; Sum of disjoint one-hot values has no carry, and stays signed-positive.
(push) (assert (distinct (slot i j) (slot a b))) (assert (distinct (bvadd (weight i j) (weight a b)) (bvor (weight i j) (weight a b)))) (check-sat) (pop)
; Negative controls: sum-only oracle is blind to transposition; wrong row
; stride causes collisions; valid largest coordinate exists.
(push) (assert (or (distinct i a) (distinct j b))) (assert (= (bvadd (_ bv1 64) (_ bv0 64)) (bvadd (_ bv0 64) (_ bv1 64)))) (check-sat) (pop)
(push) (assert (or (distinct i a) (distinct j b))) (assert (= (bvadd (bvmul i (_ bv6 64)) j) (bvadd (bvmul a (_ bv6 64)) b))) (check-sat) (pop)
(push) (assert (= (slot i j) (_ bv55 64))) (check-sat) (pop)
