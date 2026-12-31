; Two independently changing transaction debts, one pool, arbitrary integer capacity.
; Atomic steps; allocator success/free authentication assumed. No memory-order theorem.
(set-logic QF_LIA)
(declare-const C Int)
(declare-const a Int)
(declare-const b Int)
(declare-const p Int)
(declare-const q Int)
(declare-const f Int)
(declare-const P Int)
(declare-const Q Int)
(declare-const F Int)
; 0 idle, 1 charged, 2 backed, 3 aborting, 4 drained, 5 published.
(define-fun debt ((s Int) (n Int)) Int (ite (= s 0) 0 n))
(define-fun live ((s Int)) Bool (or (= s 2) (= s 3) (= s 5)))
(define-fun inv ((x Int) (y Int) (free Int)) Bool
  (and (<= 0 x 5) (<= 0 y 5) (>= free 0)
       (= (+ free (debt x a) (debt y b)) C)))
(define-fun step ((s Int) (t Int) (n Int) (u Int) (v Int)) Bool
  (or (and (= s 0) (= t 1) (>= u n) (= v (- u n)))
      (and (= s 1) (= t 2) (= v u))
      (and (= s 1) (= t 0) (= v (+ u n)))
      (and (= s 2) (= t 5) (= v u))
      (and (= s 2) (= t 3) (= v u))
      (and (= s 5) (= t 3) (= v u))
      (and (= s 3) (= t 4) (= v u))
      (and (= s 4) (= t 0) (= v (+ u n)))
      (and (= s t) (= v u))))
(define-fun transition () Bool
  (or (and (= Q q) (step p P a f F))
      (and (= P p) (step q Q b f F))))
(assert (and (> a 0) (> b 0) (>= C 0) (inv p q f)))
; Base, induction, live capacity, no early refund, and frame properties.
(push)(assert (= p 0))(assert (= q 0))(assert (not (= f C)))(check-sat)(pop)
(push)(assert transition)(assert (not (inv P Q F)))(check-sat)(pop)
(push)(assert transition)(assert (> (+ (ite (live P) a 0) (ite (live Q) b 0)) C))(check-sat)(pop)
(push)(assert transition)(assert (live p))(assert (= P 0))(check-sat)(pop)
(push)(assert transition)(assert (live q))(assert (= Q 0))(check-sat)(pop)
(push)(assert transition)(assert (= p 3))(assert (= P 4))(assert (distinct F f))(check-sat)(pop)
(push)(assert transition)(assert (distinct p P))(assert (distinct q Q))(check-sat)(pop)
(push)(assert transition)(assert (= p 4))(assert (= P 0))(assert (distinct F (+ f a)))(check-sat)(pop)
; Positive controls: peer may reserve/refund while first transaction aborts.
(push)(assert transition)(assert (= p 3))(assert (= P p))(assert (= q 0))(assert (= Q 1))(check-sat)(pop)
(push)(assert transition)(assert (= p 3))(assert (= P p))(assert (= q 4))(assert (= Q 0))(check-sat)(pop)
; Mutant controls: omit capacity check; refund from abort while live; credit free twice.
(push)(assert (= p 0))(assert (= P 1))(assert (= Q q))(assert (< f a))(assert (= F (- f a)))(assert (not (inv P Q F)))(check-sat)(pop)
(push)(assert (= p 3))(assert (= P 3))(assert (= Q q))(assert (= F (+ f a)))(assert (not (inv P Q F)))(check-sat)(pop)
(push)(assert (= p 4))(assert (= P 0))(assert (= Q q))(assert (= F (+ f a a)))(assert (not (inv P Q F)))(check-sat)(pop)
