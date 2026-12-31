; Serialized two-request accounting algebra; arbitrary nonnegative integers.
; Assumes each complete operation is serialized; does not establish locking refinement.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const used Int)
(declare-const slots Int)
(declare-const a Int)
(declare-const b Int)
(assert (and (<= 0 used cap 18446744073709551615) (<= 0 slots 2) (<= 1 a 18446744073709551615) (<= 1 b 18446744073709551615)))
(define-fun admit ((u Int) (s Int) (x Int)) Bool (and (> s 0) (<= x (- cap u))))
(define-fun u1 ((x Int)) Int (ite (admit used slots x) (+ used x) used))
(define-fun s1 ((x Int)) Int (ite (admit used slots x) (- slots 1) slots))
(define-fun second ((x Int) (y Int)) Bool (admit (u1 x) (s1 x) y))
(define-fun u2 ((x Int) (y Int)) Int (ite (second x y) (+ (u1 x) y) (u1 x)))
(define-fun s2 ((x Int) (y Int)) Int (ite (second x y) (- (s1 x) 1) (s1 x)))
; 1 aggregate capacity invariant after either serialized order
(push)(assert (or (> (u2 a b) cap) (> (u2 b a) cap) (< (s2 a b) 0) (< (s2 b a) 0)))(check-sat)(pop)
; 2 both succeed iff both fit in original aggregate byte and slot budget
(push)(assert (distinct (and (admit used slots a) (second a b)) (and (>= slots 2) (<= (+ used a b) cap))))(check-sat)(pop)
; 3 symmetry of both-admitted predicate
(push)(assert (distinct (and (admit used slots a) (second a b)) (and (admit used slots b) (second b a))))(check-sat)(pop)
; 4 both individually fit but jointly cannot: exactly one succeeds, either order
(push)(assert (and (admit used slots a) (admit used slots b) (or (< slots 2) (> (+ used a b) cap))))(assert (or (second a b) (second b a)))(check-sat)(pop)
; 5 first request denial leaves identical state for second
(push)(assert (not (admit used slots a)))(assert (distinct (second a b) (admit used slots b)))(check-sat)(pop)
; 6 both fit: same aggregate state after both orders
(push)(assert (and (>= slots 2) (<= (+ used a b) cap)))(assert (or (distinct (u2 a b) (u2 b a)) (distinct (s2 a b) (s2 b a))))(check-sat)(pop)
; 7 disjoint live refunds commute and preserve nonnegative aggregate
(push)(assert (<= (+ a b) used))(assert (or (< (- used a b) 0) (distinct (- used a b) (- used b a))))(check-sat)(pop)
; 8 if one fits and one individually cannot fit, result independent of order
(push)(assert (admit used slots a))(assert (not (admit used slots b)))(assert (or (distinct (u2 a b) (u2 b a)) (distinct (s2 a b) (s2 b a))))(check-sat)(pop)
; SAT controls: exact full-width fill, competing bytes, competing slots, order-dependent aggregate
(push)(assert (= cap 18446744073709551615))(assert (= slots 2))(assert (= (+ used a b) cap))(assert (second a b))(check-sat)(pop)
(push)(assert (= slots 2))(assert (admit used slots a))(assert (admit used slots b))(assert (not (second a b)))(check-sat)(pop)
(push)(assert (= slots 1))(assert (<= (+ used a b) cap))(assert (admit used slots a))(assert (not (second a b)))(check-sat)(pop)
(push)(assert (admit used slots a))(assert (admit used slots b))(assert (distinct (u2 a b) (u2 b a)))(check-sat)(pop)
