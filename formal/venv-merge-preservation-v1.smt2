(set-logic QF_BV)
; Per-path abstract three-way merge; zero means absent, other tokens represent
; the complete mode/type/blob tuple. No hash collision claim.
(declare-const base (_ BitVec 256))
(declare-const branch (_ BitVec 256))
(declare-const main (_ BitVec 256))
(define-fun conflict () Bool (and (distinct branch base) (distinct main base) (distinct branch main)))
(define-fun result () (_ BitVec 256) (ite (= branch base) main branch))
; Independent changes survive when the other side is unchanged.
(push) (assert (and (not conflict) (= branch base) (distinct result main))) (check-sat) (pop)
(push) (assert (and (not conflict) (= main base) (distinct result branch))) (check-sat) (pop)
; Identical concurrent changes are idempotent.
(push) (assert (and (not conflict) (= branch main) (distinct result branch))) (check-sat) (pop)
; Divergent concurrent changes cannot be automatically admitted.
(push) (assert (and (not conflict) (distinct branch base) (distinct main base) (distinct branch main))) (check-sat) (pop)
; An admitted result always comes from at least one parent.
(push) (assert (and (not conflict) (distinct result branch) (distinct result main))) (check-sat) (pop)
; A one-sided deletion is preserved; deletion versus edit is a conflict.
(push) (assert (and (not conflict) (= branch (_ bv0 256)) (= main base) (distinct result (_ bv0 256)))) (check-sat) (pop)
(push) (assert (and (not conflict) (distinct base (_ bv0 256)) (= branch (_ bv0 256)) (distinct main (_ bv0 256)) (distinct main base))) (check-sat) (pop)
; Reachability: independent branch edit, independent main deletion, divergence.
(push) (assert (and (not conflict) (distinct branch base) (= main base))) (check-sat) (pop)
(push) (assert (and (not conflict) (= branch base) (distinct base (_ bv0 256)) (= main (_ bv0 256)))) (check-sat) (pop)
(push) (assert conflict) (check-sat) (pop)
