; Back-edge fuel arithmetic matching the emitted Wasm i32 loop budget.
; Assumes every relevant cycle traverses an instrumented back edge.
(set-logic QF_BV)
(declare-const fuel (_ BitVec 32))
(declare-const edges (_ BitVec 32))
(define-fun limit () (_ BitVec 32) (_ bv4096 32))
(define-fun next () (_ BitVec 32) (bvsub fuel (_ bv1 32)))
(define-fun yield () Bool (= next (_ bv0 32)))
(assert (and (bvuge fuel (_ bv1 32)) (bvule fuel limit)))
; decrement cannot wrap
(push) (assert (bvuge next fuel)) (check-sat) (pop)
; reaching zero is equivalent to final permitted edge
(push) (assert (distinct yield (= fuel (_ bv1 32)))) (check-sat) (pop)
; nonyield preserves range
(push) (assert (not yield)) (assert (or (bvult next (_ bv1 32)) (bvuge next limit))) (check-sat) (pop)
; inductive accounting: edges before next edge and remaining fuel total 4096
(push) (assert (bvule edges limit)) (assert (= (bvadd edges fuel) limit))
(assert (or (bvuge edges limit) (distinct (bvadd (bvadd edges (_ bv1 32)) next) limit))) (check-sat) (pop)
; after 4095 edges the next edge yields
(push) (assert (= edges (_ bv4095 32))) (assert (= (bvadd edges fuel) limit))
(assert (not yield)) (check-sat) (pop)
; positive witnesses and missing-decrement mutant
(push) (assert (= fuel (_ bv1 32))) (assert yield) (check-sat) (pop)
(push) (assert (= fuel limit)) (assert (not yield)) (check-sat) (pop)
(push) (assert (= fuel limit)) (assert (not (bvult fuel fuel))) (check-sat) (pop)
