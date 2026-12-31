; Abstract arithmetic refinement for the C decimal parser's checked step.
; No claim about C memory safety, caller identity provenance or actual Atto code.
(set-logic QF_LIA)
(define-fun max-u64 () Int 18446744073709551615)
(declare-const v Int)
(declare-const d Int)
(define-fun pre () Bool (and (<= 0 v) (<= v max-u64) (<= 0 d) (<= d 9)))
(define-fun mathematical-next () Int (+ (* 10 v) d))
(define-fun guard () Bool (<= v (div (- max-u64 d) 10)))
; 1: guard cannot admit overflow.
(push)
(assert pre)(assert guard)(assert (> mathematical-next max-u64))(check-sat)
(pop)
; 2: guard never rejects a representable step.
(push)
(assert pre)(assert (not guard))(assert (<= mathematical-next max-u64))(check-sat)
(pop)
; 3: nonnegative step and multiply intermediate are representable.
(push)
(assert pre)(assert guard)(assert (or (< mathematical-next 0) (> (* 10 v) max-u64)))(check-sat)
(pop)
; 4: exact max-u64 is accepted.
(push)
(assert pre)(assert guard)(assert (= mathematical-next max-u64))(check-sat)
(pop)
; 5: max+1 is rejected.
(push)
(assert pre)(assert (not guard))(assert (= mathematical-next (+ max-u64 1)))(check-sat)
(pop)
; 6: defective guard ignores the final digit; counterexample must exist.
(push)
(assert pre)(assert (<= v (div max-u64 10)))(assert (> mathematical-next max-u64))(check-sat)
(pop)
