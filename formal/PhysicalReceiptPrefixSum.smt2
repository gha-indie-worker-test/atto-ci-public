; Arbitrary finite slot count N, selected slot i, paired prefix sums.
; Induction on k: sum of updated prefix differs by delta iff i<k.
; Recurrence for the two prefix sums is explicit in each induction step.
; Apply independently to every pool. No C++/JVM refinement or memory ordering.
(set-logic QF_AUFLIA)
(declare-const N Int)
(declare-const i Int)
(declare-const k Int)
(declare-const a (Array Int Int))
(declare-const new Int)
(declare-const s Int)
(declare-const t Int)
(declare-const u Int)
(declare-const v Int)
(declare-const cap Int)
(define-fun delta () Int (- new (select a i)))
(define-fun A () (Array Int Int) (store a i new))
(define-fun relation ((j Int) (old Int) (updated Int)) Bool
 (= updated (+ old (ite (< i j) delta 0))))
(assert (and (> N 0) (<= 0 i) (< i N) (<= 0 k N) (>= new 0) (>= (select a i) 0)))
; Base case, independent of the number of slots.
(push)(assert (not (relation 0 0 0)))(check-sat)(pop)
; Step: exact store axiom and paired fold recurrences.
(push)(assert (< k N))(assert (relation k s t))(assert (= u (+ s (select a k))))(assert (= v (+ t (select A k))))(assert (not (relation (+ k 1) u v)))(check-sat)(pop)
; At end of arbitrary finite fold, aggregate difference is exactly delta.
(push)(assert (relation N s t))(assert (distinct t (+ s delta)))(check-sat)(pop)
; Nonselected slot is unchanged.
(push)(assert (< k N))(assert (distinct k i))(assert (distinct (select A k) (select a k)))(check-sat)(pop)
; Admission into empty slot respects bounds after exact charge.
(push)(assert (= (select a i) 0))(assert (<= 0 s cap))(assert (<= new (- cap s)))(assert (relation N s t))(assert (not (<= 0 t cap)))(check-sat)(pop)
; Reclaim zeroes selected slot, under sum nonnegativity (selected charge <= sum).
(push)(assert (= new 0))(assert (<= 0 s cap))(assert (<= (select a i) s))(assert (relation N s t))(assert (not (<= 0 t cap)))(check-sat)(pop)
; Rejected update modeled by same value cannot change sum.
(push)(assert (= new (select a i)))(assert (relation N s t))(assert (distinct t s))(check-sat)(pop)
; Step controls: prefix crosses selected index, or does not.
(push)(assert (< k N))(assert (= k i))(assert (distinct delta 0))(assert (relation k s t))(assert (= u (+ s (select a k))))(assert (= v (+ t (select A k))))(assert (relation (+ k 1) u v))(check-sat)(pop)
(push)(assert (< k N))(assert (< k i))(assert (relation k s t))(assert (= u (+ s (select a k))))(assert (= v (+ t (select A k))))(assert (relation (+ k 1) u v))(check-sat)(pop)
; Defects: ignore delta on selected update; apply delta to unrelated prefix.
(push)(assert (= k i))(assert (distinct delta 0))(assert (relation k s t))(assert (= u (+ s (select a k))))(assert (= v (+ t (select a k))))(assert (not (relation (+ k 1) u v)))(check-sat)(pop)
(push)(assert (< k i))(assert (distinct delta 0))(assert (relation k s t))(assert (= u (+ s (select a k))))(assert (= v (+ t (select A k) delta)))(assert (not (relation (+ k 1) u v)))(check-sat)(pop)
