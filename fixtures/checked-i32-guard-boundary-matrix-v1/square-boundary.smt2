; Abstract mathematical integer proof of the signed i32 square guard.
; Scope: arithmetic contract only, not implementation or backend parity.
; Expected results in order: unsat, unsat, sat, sat, unsat.
(set-option :timeout 5000)
(declare-const x Int)
(declare-const a Int)
(assert (and (<= (- 2147483648) x) (<= x 2147483647)))
(assert (= a (ite (< x 0) (- x) x)))
; Safe boundary cannot overflow.
(push)
(assert (and (<= a 46340) (> (* a a) 2147483647)))
(check-sat)
(pop)
; Outside the boundary, mathematical square must overflow.
(push)
(assert (and (>= a 46341) (<= (* a a) 2147483647)))
(check-sat)
(pop)
; Negative control: admit one too many.
(push)
(assert (and (<= a 46341) (> (* a a) 2147483647)))
(check-sat)
(pop)
; Negative control: deny one too many.
(push)
(assert (and (>= a 46340) (<= (* a a) 2147483647)))
(check-sat)
(pop)
; Absolute magnitude abstraction preserves the square.
(push)
(assert (not (= (* x x) (* a a))))
(check-sat)
(pop)
