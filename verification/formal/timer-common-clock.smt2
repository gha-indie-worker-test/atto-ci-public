; Common nonnegative Java/native clock domain. Abstract integer arithmetic only.
(set-logic QF_NIA)
(define-fun sentinel () Int 9223372036854775807)
(declare-const previous Int)
(declare-const sample Int)
(declare-const deadline Int)
(declare-const tick Int)
(declare-const quotient Int)
(declare-const remainder Int)
(declare-const boundary Int)
(assert (and (<= 0 previous) (<= previous sentinel)
             (<= 0 sample) (<= sample sentinel)
             (<= 0 deadline) (< deadline sentinel)
             (> tick 0) (<= tick sentinel)
             (>= quotient 0) (>= remainder 0) (< remainder tick)
             (= deadline (+ (* quotient tick) remainder))
             (>= boundary 0) (<= boundary quotient)))
(define-fun now () Int (ite (> sample previous) sample previous))
(define-fun due () Bool (<= deadline now))
(define-fun next () Int (ite due (ite (= now sentinel) (- sentinel 1) now) (* boundary tick)))
; Clamp never goes backward and stays within the common clock domain.
(push) (assert (or (< now previous) (< now sample) (> now sentinel))) (check-sat) (pop)
; Expiry tick product and cascade boundary product fit below the reserved sentinel.
(push) (assert (or (< (* quotient tick) 0) (>= (* quotient tick) sentinel)
                   (< (* boundary tick) 0) (>= (* boundary tick) sentinel))) (check-sat) (pop)
; Future cascade bound cannot overshoot its timer deadline.
(push) (assert (not due)) (assert (> next deadline)) (check-sat) (pop)
; Due timers remain distinguishable from the empty-wheel sentinel.
(push) (assert due) (assert (or (< next 0) (>= next sentinel))) (check-sat) (pop)
; A deadline cannot be emitted early if the due predicate holds.
(push) (assert due) (assert (> deadline now)) (check-sat) (pop)
; Nonvacuity: clock saturation with a due record still has a finite next value.
(push) (assert (= now sentinel)) (assert due) (assert (= next (- sentinel 1))) (check-sat) (pop)
; Nonvacuity: a future record can have a strictly earlier cascade boundary.
(push) (assert (not due)) (assert (< next deadline)) (check-sat) (pop)
