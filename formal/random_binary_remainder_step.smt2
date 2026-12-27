; HOST_ONLY: bounded binary remainder step for candidate literal-divisor range fixture.
; Inductive relation P=q*b+r, P'=2*P+bit; q'=2*q+take.
(set-logic QF_LIA)
(declare-const b Int)
(declare-const r Int)
(declare-const bit Int)
(assert (and (<= 1 b) (<= b 4294967296) (<= 0 r) (< r b) (<= 0 bit) (<= bit 1)))
(define-fun t () Int (+ (* 2 r) bit))
(define-fun next () Int (ite (>= t b) (- t b) t))
; No intermediate exceeds signed i64; stronger bound is 2^33-1.
(push)
(assert (not (and (<= 0 t) (<= t 8589934591))))
(check-sat)
(pop)
; The next remainder preserves the inductive invariant.
(push)
(assert (not (and (<= 0 next) (< next b))))
(check-sat)
(pop)
; At most one subtraction is needed.
(push)
(assert (>= t (* 2 b)))
(check-sat)
(pop)
; Mutants: omit subtraction, subtract on every step.
(push)
(assert (>= t b))
(check-sat)
(pop)
(push)
(assert (< (- t b) 0))
(check-sat)
(pop)
