; Abstract 64-byte cache line / disjoint slab slot model.
; Mathematical integers, not target code or measured coherence traffic.
(set-logic QF_LIA)
(declare-const base Int)
(declare-const n Int)
(declare-const stride Int)
(declare-const i Int)
(declare-const j Int)
(declare-const x Int)
(declare-const y Int)
; Model two adjacent allocated slots using constant-stride divisibility.
; a,b are actual start addresses; avoid nonlinear index*stride arithmetic.
(declare-const a Int)
(declare-const b Int)
(declare-const len Int)
(declare-const maxaddr Int)
(assert (and (>= base 0) (> n 0) (> stride 0) (= (mod stride 64) 0)
             (= (mod base 64) 0) (>= a base) (= (mod a 64) 0)
             (>= b (+ a stride)) (= (mod b 64) 0)
             (> len 0) (<= len stride) (>= x 0) (< x len)
             (>= y 0) (< y len) (> maxaddr 0)))
; 1: ordered distinct padded slots cannot overlap in byte addresses.
(push) (assert (>= (+ a x) (+ b y))) (check-sat) (pop)
; 2: no pair of bytes from the distinct slots shares a 64-byte cache line.
(push) (assert (= (div (+ a x) 64) (div (+ b y) 64))) (check-sat) (pop)
; 3: checked allocation admits only when exclusive end <= address limit.
(define-fun admitted () Bool (and (<= a maxaddr) (<= stride (- maxaddr a))))
(push) (assert admitted) (assert (> (+ a stride) maxaddr)) (check-sat) (pop)
; 4: every payload byte of an admitted slot lies below exclusive limit.
(push) (assert admitted) (assert (>= (+ a x) maxaddr)) (check-sat) (pop)
; 5: admission rejects a stride that crosses the limit.
(push) (assert (> (+ a stride) maxaddr)) (assert admitted) (check-sat) (pop)
; 6: healthy layout witness (non-vacuity).
(push) (assert (= base 0)) (assert (= a 64)) (assert (= b 128))
(assert (= stride 64)) (assert (= len 24)) (assert (= maxaddr 256))
(assert admitted) (check-sat) (pop)
; 7: mutant omits bounds check; admits address-limit violation.
(push) (assert (<= a maxaddr)) (assert (> (+ a stride) maxaddr)) (check-sat) (pop)
; 8: independent unpadded adjacency witness (false sharing possible).
(push) (declare-const u Int) (declare-const v Int)
(assert (= u 0)) (assert (= v 8)) (assert (distinct u v))
(assert (= (div u 64) (div v 64))) (check-sat) (pop)
