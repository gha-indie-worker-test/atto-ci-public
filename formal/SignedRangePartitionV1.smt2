; Widened integer model of modular i64 range partitioning.
; Modular distance is reduced once because operands are signed i64.
(set-logic QF_LIA)
(define-fun mn () Int (- 9223372036854775808))
(define-fun mx () Int 9223372036854775807)
(define-fun modulus () Int 18446744073709551616)
(define-fun i64 ((v Int)) Bool (and (<= mn v) (<= v mx)))
(define-fun dist ((x Int) (lo Int)) Int (ite (>= x lo) (- x lo) (+ modulus (- x lo))))
(define-fun member ((x Int) (lo Int) (hi Int)) Bool (and (<= lo hi) (<= (dist x lo) (dist hi lo))))
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const d Int)
(declare-const x Int)
(assert (and (i64 a) (i64 b) (i64 c) (i64 d) (i64 x)))
(define-fun ordered () Bool (and (<= a b) (< b c) (<= c d)))
; Modular distance always fits u64.
(push) (assert (or (< (dist x a) 0) (>= (dist x a) modulus))) (check-sat) (pop)
; Ordered disjoint intervals cannot both match.
(push) (assert ordered) (assert (and (member x a b) (member x c d))) (check-sat) (pop)
; Adjacent intervals partition their enclosing interval.
(push) (assert ordered) (assert (= c (+ b 1)))
(assert (xor (member x a d) (or (member x a b) (member x c d)))) (check-sat) (pop)
; MAX cannot have a greater signed successor.
(push) (assert (= b mx)) (assert (< b c)) (check-sat) (pop)
; Controls: one-point gap, shared endpoint, wrapped MAX successor.
(push) (assert ordered) (assert (= c (+ b 2))) (assert (= x (+ b 1)))
(assert (member x a d)) (assert (not (or (member x a b) (member x c d)))) (check-sat) (pop)
(push) (assert (<= a b)) (assert (<= c d)) (assert (= b c)) (assert (= x b))
(assert (and (member x a b) (member x c d))) (check-sat) (pop)
(push) (assert (= b mx)) (assert (= c (- (+ b 1) modulus))) (assert (not (< b c))) (check-sat) (pop)
