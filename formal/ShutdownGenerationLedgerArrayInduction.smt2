; Arbitrary finite slot count: local publication and distinct-slot commutation.
; Sequential atomic transition over immutable arrays, not a memory model or runtime proof.
; ALL permits const-array syntax on older Z3; formulas remain quantifier-free.
(set-logic ALL)
(define-sort Ledger () (Array Int Int))
(declare-const n Int)
(declare-const g Int)
(declare-const e Int)
(declare-const f Int)
(declare-const i Int)
(declare-const j Int)
(declare-const k Int)
(declare-const v Int)
(declare-const w Int)
(declare-const a Ledger)
(assert (> n 0))
(define-fun in_range ((x Int)) Bool (and (<= 0 x) (< x n)))
(define-fun terminal ((x Int)) Bool (<= 0 x 2))
(define-fun valid ((x Int)) Bool (<= (- 1) x 2))
(define-fun allowed ((s Ledger)(epoch Int)(idx Int)(value Int)) Bool
 (and (= epoch g) (in_range idx) (terminal value) (= (select s idx) (- 1))))
(define-fun pub ((s Ledger)(epoch Int)(idx Int)(value Int)) Ledger
 (ite (allowed s epoch idx value) (store s idx value) s))
(define-fun b () Ledger (pub a e i v))
(define-fun c () Ledger (pub b f j w))
(define-fun d () Ledger (pub (pub a f j w) e i v))
; 1 stale/future generation stutters
(push)(assert (distinct e g))(assert (distinct b a))(check-sat)(pop)
; 2 invalid slot/value stutters
(push)(assert (or (not (in_range i)) (not (terminal v))))(assert (distinct b a))(check-sat)(pop)
; 3 any rejected operation stutters
(push)(assert (not (allowed a e i v)))(assert (distinct b a))(check-sat)(pop)
; 4 selected slot receives exactly its terminal value
(push)(assert (allowed a e i v))(assert (distinct (select b i) v))(check-sat)(pop)
; 5 arbitrary non-target slot remains unchanged
(push)(assert (distinct k i))(assert (distinct (select b k) (select a k)))(check-sat)(pop)
; 6 arbitrary per-slot domain invariant preserved
(push)(assert (in_range k))(assert (valid (select a k)))(assert (not (valid (select b k))))(check-sat)(pop)
; 7 terminal outcomes are immutable at every index
(push)(assert (terminal (select a k)))(assert (distinct (select b k) (select a k)))(check-sat)(pop)
; 8 replaying the same publication is idempotent
(push)(assert (distinct (pub b e i v) b))(check-sat)(pop)
; 9 distinct-index publication eligibility independent of first write
(push)(assert (distinct i j))(assert (distinct (allowed b f j w) (allowed a f j w)))(check-sat)(pop)
; 10 distinct-index operations commute, including rejections
(push)(assert (distinct i j))(assert (distinct c d))(check-sat)(pop)
; 11 if only selected slot is missing, publication completes arbitrary index.
; Pointwise premise: k=i or k was terminal; lift via universal generalization.
(push)(assert (in_range k))(assert (allowed a e i v))
(assert (or (= k i) (terminal (select a k))))(assert (not (terminal (select b k))))(check-sat)(pop)
; 12 clear to empty at arbitrary index on restart (reset expression only)
(push)(assert (in_range k))(assert (distinct (select ((as const Ledger) (- 1)) k) (- 1)))(check-sat)(pop)
; satisfiable controls: nonvacuous success, distinct successes, conflicting same slot,
; stale rejection, last-slot projection, and out-of-range rejection.
(push)(assert (allowed a e i v))(check-sat)(pop)
(push)(assert (distinct i j))(assert (allowed a e i v))(assert (allowed a f j w))(check-sat)(pop)
(push)(assert (= i j))(assert (allowed a e i v))(assert (allowed a f j w))(assert (distinct v w))(assert (distinct c d))(check-sat)(pop)
(push)(assert (distinct e g))(assert (in_range i))(assert (terminal v))(assert (= (select a i) (- 1)))(assert (= b a))(check-sat)(pop)
(push)(assert (allowed a e i v))(assert (= k i))(assert (terminal (select b k)))(check-sat)(pop)
(push)(assert (not (in_range i)))(assert (= b a))(check-sat)(pop)
