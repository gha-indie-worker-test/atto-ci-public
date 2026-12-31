(set-logic QF_LIA)
; Four supplied arguments; typed binder provides a bijective slot plan.
; Abstract proof only, not parser or guest qualification.
(declare-const s0 Int)
(declare-const s1 Int)
(declare-const s2 Int)
(declare-const s3 Int)
(declare-const v0 Int)
(declare-const v1 Int)
(declare-const v2 Int)
(declare-const v3 Int)
; A failure index of 4 means all evaluations succeeded.
(declare-const failure Int)
(assert (and (<= 0 failure) (<= failure 4)))
(define-fun valid () Bool
 (and (<= 0 s0) (< s0 4) (<= 0 s1) (< s1 4)
      (<= 0 s2) (< s2 4) (<= 0 s3) (< s3 4)
      (distinct s0 s1 s2 s3)))
(define-fun evaluated ((i Int)) Bool (and (<= 0 i) (< i 4) (<= i failure)))
(define-fun installed ((i Int)) Bool (and (<= 0 i) (< i 4) (< i failure)))
(define-fun slot ((i Int)) Int (ite (= i 0) s0 (ite (= i 1) s1 (ite (= i 2) s2 s3))))
(define-fun value ((i Int)) Int (ite (= i 0) v0 (ite (= i 1) v1 (ite (= i 2) v2 v3))))
(define-fun bound ((j Int)) Int (ite (= s0 j) v0 (ite (= s1 j) v1 (ite (= s2 j) v2 v3))))
(declare-const i Int)
(declare-const j Int)
; Every evaluated argument belongs to the source-order prefix.
(push) (assert (and valid (evaluated i) (<= 0 j) (< j i) (not (evaluated j)))) (check-sat) (pop)
; No failed or subsequent argument is installed.
(push) (assert (and valid (installed i) (>= i failure))) (check-sat) (pop)
; No two distinct supplied arguments install the same formal slot.
(push) (assert (and valid (installed i) (installed j) (not (= i j)) (= (slot i) (slot j)))) (check-sat) (pop)
; Success: slot projection is inverse to source-order evaluation and binding.
(push) (assert (and valid (= failure 4) (installed i) (not (= (bound (slot i)) (value i))))) (check-sat) (pop)
; Mutation witness: evaluate/install in formal order instead of source order.
(push) (assert (and valid (= failure 4) (= s0 1) (= s1 0) (not (= v0 v1)) (not (= (bound 0) v0)))) (check-sat) (pop)
; Mutation witness: accepting duplicate named slot before checking injectivity.
(push) (assert (and (not valid) (= failure 4) (= s0 s1) (not (= v0 v1)))) (check-sat) (pop)
; Non-vacuity witness: partial failure with a nonidentity valid slot plan.
(push) (assert (and valid (= failure 2) (= s0 3) (installed 0) (installed 1) (evaluated 2) (not (installed 2)) (not (evaluated 3)))) (check-sat) (pop)
