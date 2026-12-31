; Mathematical integer model of checked signed 64-bit withdrawal.
; SAT = witness exists; UNSAT = no witness under this formula.
; Not a proof of any compiler implementation or emitted artifact.
(set-logic QF_LIA)
(define-fun max64 () Int 9223372036854775807)
(declare-const b Int)
(declare-const a Int)
(define-fun money ((x Int)) Bool (and (<= 0 x) (<= x max64)))
(define-fun pre () Bool (and (money b) (money a) (<= a b)))
(define-fun result () Int (- b a))
; 1. Nonvacuity.
(push)
(assert pre)
(check-sat)
(pop)
; 2. Range preservation and exact postcondition.
(push)
(assert pre)
(assert (not (and (money result) (= (+ result a) b))))
(check-sat)
(pop)
; 3. Dropping balance >= amount permits an invalid result.
(push)
(assert (and (money b) (money a) (not (money result))))
(check-sat)
(pop)
; 4. Dropping amount nonnegativity admits overflow.
(push)
(assert (and (money b) (<= (- 9223372036854775808) a) (<= a b) (> result max64)))
(check-sat)
(pop)
; 5. Wrong lowering: addition instead of subtraction.
(push)
(assert pre)
(assert (not (= (+ b a) result)))
(check-sat)
(pop)
; 6. Wrong implementation: always zero.
(push)
(assert pre)
(assert (not (= 0 result)))
(check-sat)
(pop)
; 7. Contradictory precondition is vacuous.
(push)
(assert (and pre (> a b)))
(check-sat)
(pop)
