; Two independently changing transactions, two pools, arbitrary positive integer amounts.
; Serialized ledger steps, synchronous physical observations; no weak-memory theorem.
(set-logic QF_LIA)
(declare-const ca Int)
(declare-const cb Int)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const d Int)
(declare-const p Int)
(declare-const q Int)
(declare-const x Int)
(declare-const y Int)
(declare-const P Int)
(declare-const Q Int)
(declare-const X Int)
(declare-const Y Int)
; 0 vacant, 1 charged, 2 first backed, 3 both backed,
; 4 rollback first, 5 second remains, 6 drained.
(define-fun debt ((s Int) (n Int)) Int (ite (= s 0) 0 n))
(define-fun first ((s Int)) Bool (or (= s 2) (= s 3) (= s 4)))
(define-fun second ((s Int)) Bool (or (= s 3) (= s 5)))
(define-fun inv ((s Int) (t Int) (u Int) (v Int)) Bool
  (and (<= 0 s 6) (<= 0 t 6) (>= u 0) (>= v 0)
       (= (+ u (debt s a) (debt t c)) ca)
       (= (+ v (debt s b) (debt t d)) cb)))
(define-fun step ((s Int) (t Int) (m Int) (n Int) (u Int) (v Int) (U Int) (V Int)) Bool
  (or (and (= s 0) (= t 1) (>= u m) (>= v n) (= U (- u m)) (= V (- v n)))
      (and (= s 6) (= t 0) (= U (+ u m)) (= V (+ v n)))
      (and (= U u) (= V v)
           (or (= s t)
               (and (= s 1) (or (= t 2) (= t 6)))
               (and (= s 2) (or (= t 3) (= t 4)))
               (and (= s 3) (= t 5))
               (and (= s 4) (= t 6))
               (and (= s 5) (= t 6))))))
(define-fun transition () Bool
  (or (and (= Q q) (step p P a b x y X Y))
      (and (= P p) (step q Q c d x y X Y))))
(assert (and (> a 0) (> b 0) (> c 0) (> d 0) (>= ca 0) (>= cb 0) (inv p q x y)))
; 1-2: initiation and inductive conservation.
(push)(assert (= p 0))(assert (= q 0))(assert (or (distinct x ca) (distinct y cb)))(check-sat)(pop)
(push)(assert transition)(assert (not (inv P Q X Y)))(check-sat)(pop)
; 3-4: live bytes cannot exceed either pool.
(push)(assert transition)(assert (> (+ (ite (first P) a 0) (ite (first Q) c 0)) ca))(check-sat)(pop)
(push)(assert transition)(assert (> (+ (ite (second P) b 0) (ite (second Q) d 0)) cb))(check-sat)(pop)
; 5-6: cannot refund a live transaction.
(push)(assert transition)(assert (or (first p) (second p)))(assert (= P 0))(check-sat)(pop)
(push)(assert transition)(assert (or (first q) (second q)))(assert (= Q 0))(check-sat)(pop)
; 7: rollback preserves both debts and the peer state.
(push)(assert transition)(assert (= p 2))(assert (= P 4))(assert (or (distinct X x) (distinct Y y) (distinct Q q)))(check-sat)(pop)
; 8: both pool charges remain until final refund.
(push)(assert transition)(assert (= p 4))(assert (= P 6))(assert (or (distinct X x) (distinct Y y)))(check-sat)(pop)
; 9: refund restores both amounts exactly.
(push)(assert transition)(assert (= p 6))(assert (= P 0))(assert (or (distinct X (+ x a)) (distinct Y (+ y b))))(check-sat)(pop)
; 10: a single serialized step cannot advance both transactions.
(push)(assert transition)(assert (distinct p P))(assert (distinct q Q))(check-sat)(pop)
; 11-13: nonvacuous peer admission, peer refund, two live transactions.
(push)(assert transition)(assert (= p 4))(assert (= q 0))(assert (= Q 1))(check-sat)(pop)
(push)(assert transition)(assert (= p 4))(assert (= q 6))(assert (= Q 0))(check-sat)(pop)
(push)(assert transition)(assert (= p 3))(assert (= q 2))(assert (= Q 3))(check-sat)(pop)
; 14-16: weakened guards produce explicit conservation counterexamples.
(push)(assert (= p 0))(assert (= P 1))(assert (= Q q))(assert (>= x a))(assert (< y b))(assert (= X (- x a)))(assert (= Y (- y b)))(assert (not (inv P Q X Y)))(check-sat)(pop)
(push)(assert (= p 4))(assert (= P 6))(assert (= Q q))(assert (= X (+ x a)))(assert (= Y y))(assert (not (inv P Q X Y)))(check-sat)(pop)
(push)(assert (= p 6))(assert (= P 0))(assert (= Q q))(assert (= X (+ x a)))(assert (= Y (+ y b b)))(assert (not (inv P Q X Y)))(check-sat)(pop)
