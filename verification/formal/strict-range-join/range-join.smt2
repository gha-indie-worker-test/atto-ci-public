(set-logic QF_LIA)
; Abstract range join: inclusive endpoints, optional exclusions of 0 and -1.
; All facts are about one stable binding version. Dead branches contribute no facts.
(declare-const al Int) (declare-const ah Int)
(declare-const bl Int) (declare-const bh Int)
(declare-const az Bool) (declare-const am Bool)
(declare-const bz Bool) (declare-const bm Bool)
(declare-const x Int)
(assert (and (<= (- 9223372036854775808) al) (<= al ah) (<= ah 9223372036854775807)
             (<= (- 9223372036854775808) bl) (<= bl bh) (<= bh 9223372036854775807)))
(define-fun has ((l Int)(h Int)(z Bool)(m Bool)(v Int)) Bool
 (and (<= l v h) (or (not z) (distinct v 0)) (or (not m) (distinct v (- 1)))))
(define-fun inA () Bool (has al ah az am x))
(define-fun inB () Bool (has bl bh bz bm x))
(define-fun jl () Int (ite (< al bl) al bl))
(define-fun jh () Int (ite (> ah bh) ah bh))
(define-fun jz () Bool (and (not (has al ah az am 0)) (not (has bl bh bz bm 0))))
(define-fun jm () Bool (and (not (has al ah az am (- 1))) (not (has bl bh bz bm (- 1)))))
(define-fun inJ () Bool (has jl jh jz jm x))
(push) (assert inA) (assert (not inJ)) (check-sat) (pop)
(push) (assert inB) (assert (not inJ)) (check-sat) (pop)
; Excluding zero after a join is safe for either contributing branch.
(push) (assert jz) (assert (= x 0)) (assert (or inA inB)) (check-sat) (pop)
; Likewise -1, which matters for signed-min divided by -1.
(push) (assert jm) (assert (= x (- 1))) (assert (or inA inB)) (check-sat) (pop)
; One returning arm: the continuation inherits only the other arm.
(declare-const takeA Bool) (declare-const returnsA Bool) (declare-const returnsB Bool)
(define-fun reaches () Bool (ite takeA (and inA (not returnsA)) (and inB (not returnsB))))
(define-fun continuation () Bool (ite returnsA inB (ite returnsB inA inJ)))
(push) (assert reaches) (assert (not continuation)) (check-sat) (pop)
; A relational upper bound can be retained at a join only if both live arms prove it.
(declare-const parameter Int)
(declare-const boundA Bool) (declare-const boundB Bool)
(assert (=> (and inA boundA takeA) (<= x parameter)))
(assert (=> (and inB boundB (not takeA)) (<= x parameter)))
(define-fun joinedBound () Bool (ite returnsA boundB (ite returnsB boundA (and boundA boundB))))
(push) (assert reaches) (assert joinedBound) (assert (> x parameter)) (check-sat) (pop)
; Mutant: retain zero exclusion if either arm excludes it.
(push) (assert (= x 0)) (assert inB) (assert (not (has al ah az am 0))) (assert (not inA)) (check-sat) (pop)
; Mutant: union rather than intersect relational upper bounds of two live arms.
(push) (assert (not returnsA)) (assert (not returnsB)) (assert (not takeA)) (assert reaches) (assert boundA) (assert (not boundB)) (assert (> x parameter)) (check-sat) (pop)
