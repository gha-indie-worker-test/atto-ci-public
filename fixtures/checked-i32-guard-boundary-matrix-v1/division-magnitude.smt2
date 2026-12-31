; Abstract truncating signed i32 quotient/remainder magnitude obligations.
; a = |x|, b = |y|, q = floor(a/b), r = a mod b for b > 0.
; Linear abstraction retains necessary magnitude constraints; it does not
; implement division, prove compiler lowering, or choose a remainder trap policy.
; Expected: unsat unsat unsat unsat sat sat.
(set-logic QF_LIA)
(declare-const a Int)
(declare-const b Int)
(declare-const q Int)
(declare-const r Int)
(declare-const x-negative Bool)
(declare-const y-negative Bool)
(assert (and (<= 0 a) (<= a (ite x-negative 2147483648 2147483647))))
(assert (and (<= 1 b) (<= b (ite y-negative 2147483648 2147483647))))
(assert (and (<= 0 q) (<= q a) (<= 0 r) (< r b) (<= r a)))
; Dividing a positive magnitude by at least two cannot preserve that magnitude.
; The actual quotient satisfies this necessary (weaker) constraint.
(assert (=> (and (> a 0) (>= b 2)) (< q a)))
(define-fun exceptional () Bool
  (and x-negative y-negative (= a 2147483648) (= b 1)))
(define-fun quotient () Int (ite (= x-negative y-negative) q (- q)))
(define-fun remainder () Int (ite x-negative (- r) r))
(push)
(assert (and (not exceptional) (> quotient 2147483647)))
(check-sat)
(pop)
(push)
(assert (< quotient (- 2147483648)))
(check-sat)
(pop)
(push)
(assert (> remainder 2147483647))
(check-sat)
(pop)
(push)
(assert (< remainder (- 2147483648)))
(check-sat)
(pop)
; Witness the excluded signed overflow pair.
(push)
(assert (and exceptional (= q a) (= r 0) (> quotient 2147483647)))
(check-sat)
(pop)
; The adjacent valid minimum/positive-one quotient remains admissible.
(push)
(assert (and x-negative (not y-negative) (= a 2147483648) (= b 1)
             (= q a) (= r 0) (= quotient (- 2147483648)) (not exceptional)))
(check-sat)
(pop)
