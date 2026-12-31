; Abstract rank composition, integer arithmetic, not compiler refinement.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const p Int)
(declare-const L Int)
(define-fun h () Int (+ 1 (ite (>= a b) a b)))
(assert (and (>= a 0) (>= b 0) (>= p 0) (>= L 1)))
; Two-child recurrence bounds every path through either child.
(push)
(assert (or (< h (+ 1 a)) (< h (+ 1 b))))
(check-sat)
(pop)
; Prefix composition is exactly equivalent to checking both child paths.
(push)
(assert (distinct (<= (+ p h) L) (and (<= (+ p 1 a) L) (<= (+ p 1 b) L))))
(check-sat)
(pop)
; Leaf recurrence yields one activation.
(push)
(assert (= a 0)) (assert (= b 0)) (assert (distinct h 1))
(check-sat)
(pop)
; A rank-decreasing edge cannot preserve or increase rank.
(push)
(assert (<= h a))
(check-sat)
(pop)
; Cache-hit mutant: child alone fits but prefix + child exceeds limit.
(push)
(assert (>= a 1)) (assert (>= p 1)) (assert (<= a L)) (assert (> (+ p a) L))
(check-sat)
(pop)
; Boundary admission is feasible.
(push)
(assert (= a 31)) (assert (= b 0)) (assert (= p 0)) (assert (= L 32)) (assert (= (+ p h) L))
(check-sat)
(pop)
