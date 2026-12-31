; Canonical slot insertion: arbitrary symbolic cardinality and rank.
; Assumes old plan bijects fields to [0,n), with an insertion rank k.
; The transform moves old ranks >= k one position to the right.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const k Int)
(declare-const a Int)
(declare-const b Int)
(declare-const q Int)
(define-fun shift ((r Int)) Int (ite (< r k) r (+ r 1)))
(define-fun unshift ((s Int)) Int (ite (< s k) s (- s 1)))
(assert (and (<= 0 n) (<= 0 k) (<= k n)))
; Every old slot remains in bounds.
(push)
(assert (and (<= 0 a) (< a n)))
(assert (not (and (<= 0 (shift a)) (< (shift a) (+ n 1)))))
(check-sat)
(pop)
; Old fields cannot collide after shifting.
(push)
(assert (and (<= 0 a) (< a n) (<= 0 b) (< b n) (distinct a b)))
(assert (= (shift a) (shift b)))
(check-sat)
(pop)
; New field occupies exactly the vacant slot.
(push)
(assert (and (<= 0 a) (< a n)))
(assert (= (shift a) k))
(check-sat)
(pop)
; Every other slot has an old slot as its preimage.
(push)
(assert (and (<= 0 q) (< q (+ n 1)) (distinct q k)))
(assert (not (and (<= 0 (unshift q)) (< (unshift q) n) (= (shift (unshift q)) q))))
(check-sat)
(pop)
; Old order is strictly preserved.
(push)
(assert (and (<= 0 a) (< a b) (< b n)))
(assert (not (< (shift a) (shift b))))
(check-sat)
(pop)
; Insertion partitions the old order at the chosen rank.
(push)
(assert (and (<= 0 a) (< a n)))
(assert (not (= (< a k) (< (shift a) k))))
(check-sat)
(pop)
; Negative control: no shift means an existing field may collide with k.
(push)
(assert (and (<= 0 a) (< a n) (= a k)))
(check-sat)
(pop)
; Positive control: insert into the middle of a nonempty layout.
(push)
(assert (and (= n 4) (= k 2) (= a 2) (= (shift a) 3)))
(check-sat)
(pop)
