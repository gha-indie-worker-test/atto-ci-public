; Three slots, two pin locations; logical accounting under atomic operations.
(set-logic QF_LIA)
(declare-const cur Int)
(declare-const a Int)
(declare-const b Int)
(declare-const target Int)
(define-fun slot ((x Int)) Bool (and (<= 0 x) (< x 3)))
(define-fun handle ((x Int)) Bool (or (= x (- 1)) (slot x)))
(define-fun count ((x Int) (p Int) (q Int)) Int (+ (ite (= x p) 1 0) (ite (= x q) 1 0)))
(define-fun free ((x Int)) Bool (and (slot x) (distinct x cur) (= (count x a b) 0)))
(define-fun full () Bool (not (or (free 0) (free 1) (free 2))))
(define-fun two_old () Bool (and (slot a) (slot b) (distinct a b) (distinct a cur) (distinct b cur)))
(assert (and (slot cur) (handle a) (handle b)))
; 1-2: exact characterization of full-pool rejection.
(push) (assert (xor full two_old)) (check-sat) (pop)
(push) (assert (and full (or (= a b) (= a (- 1)) (= b (- 1))))) (check-sat) (pop)
; 3: legal publication never overwrites a pinned or current slot.
(push) (assert (and (free target) (or (= target cur) (= target a) (= target b)))) (check-sat) (pop)
; 4-5: decrement only the released slot and preserve nonnegative count.
(push) (assert (and (slot a) (slot target) (distinct (count target (- 1) b) (- (count target a b) (ite (= target a) 1 0))))) (check-sat) (pop)
(push) (assert (and (slot a) (< (- (count a a b) 1) 0))) (check-sat) (pop)
; 6: pin from empty location increments only the current slot.
(push) (assert (and (= a (- 1)) (slot target) (distinct (count target cur b) (+ (count target a b) (ite (= target cur) 1 0))))) (check-sat) (pop)
; 7: move assignment releases the destination and preserves source ownership.
(push) (assert (and (slot target) (distinct (count target (- 1) a) (- (count target a b) (ite (= target b) 1 0))))) (check-sat) (pop)
; 8: two handles cannot account for three pins.
(push) (assert (> (+ (count 0 a b) (count 1 a b) (count 2 a b)) 2)) (check-sat) (pop)
; 9-10: positive witnesses for full pool and two pins sharing one current slot.
(push) (assert full) (check-sat) (pop)
(push) (assert (and (= a cur) (= b cur) (not full))) (check-sat) (pop)
; 11-13: weakened rule witnesses (omit pin check, omit move release, duplicate move token).
(push) (assert (and (slot target) (distinct target cur) (= target a))) (check-sat) (pop)
(push) (assert (and (slot b) (slot target) (distinct (count target (- 1) a) (count target a b)))) (check-sat) (pop)
(push) (assert (and (slot a) (slot target) (distinct (count target a a) (count target (- 1) a)))) (check-sat) (pop)
