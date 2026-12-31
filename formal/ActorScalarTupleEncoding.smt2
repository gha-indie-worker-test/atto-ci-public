; Canonical finite scalar tuple encoding: a reference abstraction, not a compiler proof.
(set-logic QF_LIA)
(declare-const t Int)
(declare-const u Int)
(declare-const m Bool)
(declare-const n Bool)
(declare-const r Int)
(declare-const s Int)
(define-fun paramType ((x Int)) Bool (or (= x 0) (= x 1)))
(define-fun returnType ((x Int)) Bool (and (<= 0 x) (<= x 2)))
(define-fun code ((x Int) (b Bool)) Int (+ (* 2 x) (ite b 1 0)))
(define-fun validCode ((c Int)) Bool (and (<= 0 c) (<= c 3)))
(define-fun admitted ((x Int) (b Bool) (y Int) (c Bool) (rr Int) (ss Int)) Bool
 (and (paramType x) (paramType y) (returnType rr) (returnType ss) (= rr ss) (= x y) (= b c)))
(define-fun encoded ((x Int) (b Bool) (y Int) (c Bool) (rr Int) (ss Int)) Bool
 (and (validCode (code x b)) (validCode (code y c)) (returnType rr) (returnType ss) (= rr ss) (= (code x b) (code y c))))
; Valid parameter tuple maps inside the finite code domain.
(push) (assert (paramType t)) (assert (not (validCode (code t m)))) (check-sat) (pop)
; Code domain cannot admit an unsupported type.
(push) (assert (validCode (code t m))) (assert (not (paramType t))) (check-sat) (pop)
; Injectivity: no two distinct valid normalized tuples share a code.
(push) (assert (paramType t)) (assert (paramType u)) (assert (= (code t m) (code u n))) (assert (or (distinct t u) (distinct m n))) (check-sat) (pop)
; Equality and admissibility equivalence, including exact result domain.
(push) (assert (distinct (admitted t m u n r s) (encoded t m u n r s))) (check-sat) (pop)
; Positive mutable bool with void return.
(push) (assert (= t 1)) (assert (= u 1)) (assert m) (assert n) (assert (= r 2)) (assert (= s 2)) (assert (encoded t m u n r s)) (check-sat) (pop)
; Mutant drops mutable binding.
(push) (assert (paramType t)) (assert (= t u)) (assert (distinct m n)) (assert (= r 0)) (assert (= r s)) (assert (not (admitted t m u n r s))) (check-sat) (pop)
; Mutant admits equal unsupported codes without domain check.
(push) (assert (= t 2)) (assert (= t u)) (assert (= m n)) (assert (= (code t m) (code u n))) (assert (= r 0)) (assert (= r s)) (assert (not (admitted t m u n r s))) (check-sat) (pop)
; Mutant ignores return identity.
(push) (assert (= t 0)) (assert (= t u)) (assert (= m n)) (assert (returnType r)) (assert (returnType s)) (assert (distinct r s)) (assert (not (encoded t m u n r s))) (check-sat) (pop)
