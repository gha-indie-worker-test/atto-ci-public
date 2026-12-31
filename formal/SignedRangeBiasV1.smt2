; Signed i64 range dispatch via unsigned order-preserving bias.
; Abstract bit-vector contract, not a proof of generated code.
(set-logic QF_BV)
(declare-const x (_ BitVec 64))
(declare-const lo (_ BitVec 64))
(declare-const hi (_ BitVec 64))
(define-fun bias ((v (_ BitVec 64))) (_ BitVec 64) (bvxor v #x8000000000000000))
(define-fun signed-in () Bool (and (bvsle lo x) (bvsle x hi)))
(define-fun biased-in () Bool (and (bvule (bias lo) (bias x)) (bvule (bias x) (bias hi))))
(push) (assert (xor (bvslt x lo) (bvult (bias x) (bias lo)))) (check-sat) (pop)
(push) (assert (xor (bvsle x hi) (bvule (bias x) (bias hi)))) (check-sat) (pop)
(push) (assert (xor signed-in biased-in)) (check-sat) (pop)
(push) (assert (bvsgt lo hi)) (assert biased-in) (check-sat) (pop)
(push) (assert (xor (= x lo) (= (bias x) (bias lo)))) (check-sat) (pop)
; Mutation controls: unsigned order without bias, biasing only one operand,
; and exclusive instead of inclusive upper endpoint.
(push) (assert (xor (bvslt x lo) (bvult x lo))) (check-sat) (pop)
(push) (assert (xor (bvslt x lo) (bvult (bias x) lo))) (check-sat) (pop)
(push) (assert (= x hi)) (assert (bvsle lo hi)) (assert signed-in) (assert (not (and (bvule (bias lo) (bias x)) (bvult (bias x) (bias hi))))) (check-sat) (pop)
