; Cardinality abstraction, arbitrary finite roster and independent participant set.
; Authenticated distinct voters, one durable decision per voter per scope/epoch
; are assumptions; no cryptographic or cross-epoch consensus refinement.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const a Int)
(declare-const b Int)
(declare-const both Int)
(declare-const participants Int)
(declare-const prepared Int)
(declare-const wrong-scope Int)
(declare-const commit Bool)
(assert (and (> n 0) (<= 0 a n) (<= 0 b n)
             (<= 0 both a) (<= both b) (<= (- (+ a b) both) n)
             (> participants 0) (<= 0 prepared participants)
             (<= 0 wrong-scope prepared)))
(define-fun majority ((x Int)) Bool (> (* 2 x) n))
(define-fun admissible () Bool
 (and (majority a) (or (not commit)
   (and (= prepared participants) (= wrong-scope 0)))))
; Strict majority intersections, arbitrary roster size.
(push) (assert (and (majority a) (majority b) (= both 0))) (check-sat) (pop)
; Intersection is at least the excess of the combined cardinalities.
(push) (assert (and (majority a) (majority b) (< both (- (+ a b) n)))) (check-sat) (pop)
; A strict majority cannot fit entirely in the complement of another majority.
(push) (assert (and (majority a) (majority b) (<= b (- n a)))) (check-sat) (pop)
; Commit needs every distinct participant with correctly scoped preparation.
(push) (assert (and admissible commit (< prepared participants))) (check-sat) (pop)
(push) (assert (and admissible commit (> wrong-scope 0))) (check-sat) (pop)
; Abort still requires a strict signed voter majority.
(push) (assert (and admissible (not commit) (not (majority a)))) (check-sat) (pop)
; Controls: non-strict half quorum permits disjoint certificates;
; majority alone admits incomplete preparation; raw count admits scope substitution.
(push) (assert (and (= n 4) (= a 2) (= b 2) (= both 0))) (check-sat) (pop)
(push) (assert (and (majority a) commit (< prepared participants))) (check-sat) (pop)
(push) (assert (and (majority a) commit (= prepared participants) (> wrong-scope 0))) (check-sat) (pop)
