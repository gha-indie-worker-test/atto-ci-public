(set-logic QF_LIA)
; Model exact signed-64 arithmetic after an exact widened multiplication.
; p is the mathematical product, abstracted to an arbitrary integer in
; the signed-128 range. This overapproximation proves the stage-composition
; contract, not correctness of a multiplication lowering or actual compiler.
(declare-const p Int)
(declare-const b Int)
(define-fun fits ((v Int)) Bool
  (and (<= (- 9223372036854775808) v) (<= v 9223372036854775807)))
(assert (and (<= (- 170141183460469231731687303715884105728) p)
             (<= p 170141183460469231731687303715884105727)))
(assert (fits b))
(define-fun sequential_ok () Bool (and (fits p) (fits (+ p b))))
(define-fun first_trap () Bool (not (fits p)))
(define-fun second_trap () Bool (and (fits p) (not (fits (+ p b)))))
(define-fun final_only_ok () Bool (fits (+ p b)))
; Exactly one of normal completion, multiplication trap, addition trap.
(push)
(assert (not (= (+ (ite sequential_ok 1 0) (ite first_trap 1 0) (ite second_trap 1 0)) 1)))
(check-sat)
(pop)
; A successful checked sequence cannot fail a mathematical final-range check.
(push)
(assert (and sequential_ok (not final_only_ok)))
(check-sat)
(pop)
; Final-only admission differs precisely when an intermediate overflow cancels.
(push)
(assert (not (= (and final_only_ok (not sequential_ok)) (and final_only_ok first_trap))))
(check-sat)
(pop)
; Under an established safe multiplication, final-only and sequential agree.
(push)
(assert (and (fits p) (distinct sequential_ok final_only_ok)))
(check-sat)
(pop)
; Concrete sensitivity witnesses: actual i64 operand products can cancel
; overflow in either direction, but the source checked sequence must trap.
(push)
(assert (= p (* 9223372036854775807 2)))
(assert (= b (- 9223372036854775807)))
(assert (and final_only_ok first_trap))
(check-sat)
(pop)
(push)
(assert (= p (* (- 4611686018427387905) 2)))
(assert (= b 2))
(assert (and final_only_ok first_trap))
(check-sat)
(pop)
; A safe multiplication followed by overflowing addition must still trap.
(push)
(assert (= p 9223372036854775807))
(assert (= b 1))
(assert second_trap)
(check-sat)
(pop)
