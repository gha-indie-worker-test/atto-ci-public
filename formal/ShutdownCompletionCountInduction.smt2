; Prefix-count induction certificate for a finite generation ledger.
; Local sequential proof, not a concurrent counter implementation.
(set-logic ALL)
(define-sort A () (Array Int Int))
(declare-const n Int)
(declare-const k Int)
(declare-const i Int)
(declare-const g Int)
(declare-const e Int)
(declare-const v Int)
(declare-const a A)
(declare-const p A)
(define-fun valid ((x Int)) Bool (<= (- 1) x 2))
(define-fun term ((x Int)) Int (ite (<= 0 x 2) 1 0))
(define-fun range ((x Int)) Bool (and (<= 0 x) (< x n)))
(assert (> n 0))
(define-fun admit () Bool (and (= e g) (range i) (<= 0 v 2) (= (select a i) (- 1))))
(define-fun b () A (ite admit (store a i v) a))
(define-fun old ((x Int)) Int (select p x))
(define-fun new ((x Int)) Int (+ (old x) (ite (and admit (< i x)) 1 0)))
(define-fun old_step () Bool (= (old (+ k 1)) (+ (old k) (term (select a k)))))
(define-fun new_step () Bool (= (new (+ k 1)) (+ (new k) (term (select b k)))))
; 1 prefix base preserved
(push)(assert (= (old 0) 0))(assert (distinct (new 0) 0))(check-sat)(pop)
; 2 recurrence preserved at arbitrary index
(push)(assert (range k))(assert (valid (select a k)))(assert old_step)(assert (not new_step))(check-sat)(pop)
; 3 bounds inductive step for prefix recurrence
(push)(assert (range k))(assert (<= 0 (old k) k))(assert old_step)(assert (not (<= 0 (old (+ k 1)) (+ k 1))))(check-sat)(pop)
; 4 all-terminal prefix equivalence step, using old(k)=k as induction hypothesis
(declare-const all_prefix Bool)
(push)(assert (range k))(assert (<= 0 (old k) k))(assert old_step)
(assert (= all_prefix (= (old k) k)))
(assert (distinct (and all_prefix (= (term (select a k)) 1)) (= (old (+ k 1)) (+ k 1))))(check-sat)(pop)
; 5 accepted once-only publication adds exactly one to count
(push)(assert admit)(assert (distinct (new n) (+ (old n) 1)))(check-sat)(pop)
; 6 rejected publication leaves count unchanged
(push)(assert (not admit))(assert (distinct (new n) (old n)))(check-sat)(pop)
; 7 duplicate terminal receipt cannot change count
(push)(assert (= (term (select a i)) 1))(assert (distinct (new n) (old n)))(check-sat)(pop)
; 8 stale receipt cannot change count
(push)(assert (distinct e g))(assert (distinct (new n) (old n)))(check-sat)(pop)
; 9 reset prefix is zero everywhere, recurrence over empty array
(push)(assert (range k))(assert (distinct 0 (+ 0 (term (select ((as const A) (- 1)) k)))))(check-sat)(pop)
; 10 last incomplete prefix cannot be reported complete after a rejection
(push)(assert (not admit))(assert (< (old n) n))(assert (= (new n) n))(check-sat)(pop)
; SAT controls: admissible, duplicate, last completion, recurrence, and two wrong count rules
(push)(assert admit)(assert (= (old n) 0))(check-sat)(pop)
(push)(assert (= e g))(assert (range i))(assert (= (term (select a i)) 1))(assert (not admit))(check-sat)(pop)
(push)(assert admit)(assert (= (old n) (- n 1)))(assert (= (new n) n))(check-sat)(pop)
(push)(assert (range k))(assert (valid (select a k)))(assert old_step)(assert new_step)(check-sat)(pop)
; mutant: increment on every duplicate
(push)(assert (range i))(assert (= (term (select a i)) 1))(assert (distinct (+ (old n) 1) (new n)))(check-sat)(pop)
; mutant: omit increment on successful publication
(push)(assert admit)(assert (distinct (old n) (new n)))(check-sat)(pop)
