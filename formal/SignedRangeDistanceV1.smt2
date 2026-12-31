; Signed i64 closed interval membership using modular distance.
; Abstract bit-vector contract; no generated-code refinement claim.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(declare-const lo (_ BitVec 64))
(declare-const hi (_ BitVec 64))
(define-fun valid () Bool (bvsle lo hi))
(define-fun ref () Bool (and (bvsle lo x) (bvsle x hi)))
(define-fun distance () (_ BitVec 64) (bvsub x lo))
(define-fun span () (_ BitVec 64) (bvsub hi lo))
(define-fun fast () Bool (and valid (bvule distance span)))
; All intervals, including inverted bounds.
(push) (assert (xor ref fast)) (check-sat) (pop)
; Degenerate interval is equality.
(push) (assert (= lo hi)) (assert (xor fast (= x lo))) (check-sat) (pop)
; Full signed domain must admit every input.
(push) (assert (= lo #x8000000000000000)) (assert (= hi #x7fffffffffffffff)) (assert (not fast)) (check-sat) (pop)
; Mutation controls: omit validity, signed distance comparison, exclusive upper bound.
(push) (assert (not valid)) (assert (bvule distance span)) (check-sat) (pop)
(push) (assert valid) (assert (xor ref (bvsle distance span))) (check-sat) (pop)
(push) (assert valid) (assert (= x hi)) (assert ref) (assert (not (bvult distance span))) (check-sat) (pop)
