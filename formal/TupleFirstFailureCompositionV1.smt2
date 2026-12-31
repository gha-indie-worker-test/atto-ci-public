; Abstract ordered operand summary: (length, first failure or length).
; All lengths are unbounded mathematical integers. Inductive composition
; assumes each child summary is accurate; no compiler refinement claimed.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const c Int)
(declare-const x Int)
(declare-const y Int)
(declare-const z Int)
(assert (and (<= 0 x a) (<= 0 y b) (<= 0 z c)))
(define-fun join ((n Int) (f Int) (g Int)) Int (ite (< f n) f (+ n g)))
; Closure: valid summaries compose to a valid summary.
(push)
(assert (not (<= 0 (join a x y) (+ a b))))
(check-sat)
(pop)
; Associativity: regrouping preserves first failure position.
(push)
(assert (distinct (join (+ a b) (join a x y) z) (join a x (join b y z))))
(check-sat)
(pop)
; Empty groups are identities on both sides.
(push)
(assert (or (distinct (join 0 0 x) x) (distinct (join a x 0) x)))
(check-sat)
(pop)
; Success requires every operand group to succeed.
(push)
(assert (distinct (= (join a x y) (+ a b)) (and (= x a) (= y b))))
(check-sat)
(pop)
; Prefix failure is preserved regardless of later groups.
(push)
(assert (< x a))
(assert (distinct (join a x y) x))
(check-sat)
(pop)
; No prefix failure means the right summary shifts by prefix length.
(push)
(assert (= x a))
(assert (distinct (join a x y) (+ a y)))
(check-sat)
(pop)
; Mutant: ignore discarded left group (even if it fails).
(push)
(assert (< x a))
(assert (distinct (join a x y) (+ a y)))
(check-sat)
(pop)
; Mutant: fail to shift right group's failure index.
(push)
(assert (and (= x a) (> a 0) (< y b)))
(assert (distinct (join a x y) y))
(check-sat)
(pop)
; Mutant: prefer later failure when both groups fail.
(push)
(assert (and (< x a) (< y b)))
(assert (distinct (join a x y) (+ a y)))
(check-sat)
(pop)
