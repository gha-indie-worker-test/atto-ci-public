; Arbitrary-capacity ring arithmetic, integer abstraction; not array contents,
; machine overflow, synchronization, or actual runtime refinement.
(set-logic QF_LIA)
(declare-const N Int)
(declare-const h Int)
(declare-const t Int)
(declare-const q Int)
(declare-const k Int)
(define-fun pos ((H Int) (K Int)) Int
  (ite (< (+ H K) N) (+ H K) (- (+ H K) N)))
(define-fun adv ((I Int)) Int (ite (= (+ I 1) N) 0 (+ I 1)))
(define-fun inv ((H Int) (T Int) (Q Int)) Bool
  (and (> N 0) (<= 0 H) (< H N) (<= 0 T) (< T N)
       (<= 0 Q) (<= Q N) (= T (pos H Q))))
; 1: initialization for any positive capacity.
(push)(assert (> N 0))(assert (not (inv 0 0 0)))(check-sat)(pop)
(assert (inv h t q))
; 2-3: enqueue and dequeue preserve all cursor/count bounds.
(push)(assert (< q N))(assert (not (inv h (adv t) (+ q 1))))(check-sat)(pop)
(push)(assert (> q 0))(assert (not (inv (adv h) t (- q 1))))(check-sat)(pop)
; 4: tail aliases head exactly when empty or full.
(push)(assert (not (= (= h t) (or (= q 0) (= q N)))))(check-sat)(pop)
; 5: enqueue cannot overwrite any occupied logical position.
(push)(assert (< q N))(assert (<= 0 k))(assert (< k q))
(assert (= t (pos h k)))(check-sat)(pop)
; 6: all occupied logical positions have valid physical indices.
(push)(assert (<= 0 k))(assert (< k q))
(assert (not (and (<= 0 (pos h k)) (< (pos h k) N))))(check-sat)(pop)
; 7: dequeue preserves the physical position of each surviving entry.
(push)(assert (<= 1 k))(assert (< k q))
(assert (not (= (pos h k) (pos (adv h) (- k 1)))))(check-sat)(pop)
; 8: new entry is appended at the old tail (new last logical position).
(push)(assert (< q N))(assert (not (= t (pos h (- (+ q 1) 1)))))(check-sat)(pop)
; 9: no occupied position aliases another occupied position.
(declare-const j Int)
(push)(assert (<= 0 k))(assert (< k j))(assert (< j q))
(assert (= (pos h k) (pos h j)))(check-sat)(pop)
; Negative controls: missing tail/head advance, enqueue while full,
; dequeue while empty, and off-by-one wrapping.
(push)(assert (< q N))(assert (not (inv h t (+ q 1))))(check-sat)(pop)
(push)(assert (> q 0))(assert (not (inv h t (- q 1))))(check-sat)(pop)
(push)(assert (= q N))(assert (not (inv h (adv t) (+ q 1))))(check-sat)(pop)
(push)(assert (= q 0))(assert (not (inv (adv h) t (- q 1))))(check-sat)(pop)
(push)(assert (< q N))(assert (= (+ t 1) N))
(assert (not (inv h (+ t 1) (+ q 1))))(check-sat)(pop)
