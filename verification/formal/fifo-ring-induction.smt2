; Abstract FIFO ring index proof, arbitrary positive capacity. Serialized operations.
; No claims about C++ memory ordering, slot identities or implementation extraction.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const h Int)
(declare-const t Int)
(declare-const c Int)
(declare-const k Int)
(define-fun advance ((x Int)) Int (ite (= (+ x 1) n) 0 (+ x 1)))
(define-fun offset ((x Int) (d Int)) Int (ite (>= (+ x d) n) (- (+ x d) n) (+ x d)))
(define-fun inv ((a Int) (b Int) (q Int)) Bool (and (> n 0) (<= 0 a) (< a n) (<= 0 b) (< b n) (<= 0 q n) (= b (offset a q))))
(define-fun member ((x Int) (a Int) (q Int)) Bool (and (<= 0 x) (< x n) (< (ite (>= x a) (- x a) (+ (- x a) n)) q)))
(define-fun pre () Bool (inv h t c))
; empty initialization
(push) (assert (> n 0)) (assert (not (inv 0 0 0))) (check-sat) (pop)
; full seeded initialization
(push) (assert (> n 0)) (assert (not (inv 0 0 n))) (check-sat) (pop)
; enqueue preserves invariant and never overwrites a live entry
(push) (assert pre) (assert (< c n)) (assert (not (inv h (advance t) (+ c 1)))) (check-sat) (pop)
(push) (assert pre) (assert (< c n)) (assert (member t h c)) (check-sat) (pop)
; dequeue preserves invariant and consumes occupied head only
(push) (assert pre) (assert (> c 0)) (assert (not (inv (advance h) t (- c 1)))) (check-sat) (pop)
(push) (assert pre) (assert (> c 0)) (assert (not (member h h c))) (check-sat) (pop)
; exact live membership change on enqueue and dequeue, arbitrary index k
(push) (assert pre) (assert (< c n)) (assert (not (= (member k h (+ c 1)) (or (member k h c) (= k t))))) (check-sat) (pop)
(push) (assert pre) (assert (> c 0)) (assert (not (= (member k (advance h) (- c 1)) (and (member k h c) (not (= k h)))))) (check-sat) (pop)
; empty/full distinguished by count even though indices coincide
(push) (assert pre) (assert (= h t)) (assert (not (or (= c 0) (= c n)))) (check-sat) (pop)
; controls: wrap, full, empty, capacity 1
(push) (assert pre) (assert (> n 1)) (assert (< c n)) (assert (= t (- n 1))) (assert (= (advance t) 0)) (check-sat) (pop)
(push) (assert pre) (assert (= c n)) (check-sat) (pop)
(push) (assert pre) (assert (= c 0)) (check-sat) (pop)
(push) (assert pre) (assert (= n 1)) (assert (= c 1)) (assert (inv (advance h) t 0)) (check-sat) (pop)
; mutation witnesses: missing wrap, admission to full, dequeue empty, stale tail
(push) (assert pre) (assert (< c n)) (assert (= t (- n 1))) (assert (not (inv h (+ t 1) (+ c 1)))) (check-sat) (pop)
(push) (assert pre) (assert (= c n)) (assert (not (inv h (advance t) (+ c 1)))) (check-sat) (pop)
(push) (assert pre) (assert (= c 0)) (assert (not (inv (advance h) t (- c 1)))) (check-sat) (pop)
(push) (assert pre) (assert (> n 1)) (assert (< c n)) (assert (not (inv h t (+ c 1)))) (check-sat) (pop)
