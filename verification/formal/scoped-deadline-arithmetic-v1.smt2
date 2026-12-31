; Abstract nonnegative signed-i64 monotonic tick domain.
(set-logic QF_LIA)
(declare-const now Int)
(declare-const duration Int)
(declare-const parent Int)
(declare-const sleep Int)
(declare-const observed Int)
(define-fun max-tick () Int 9223372036854775807)
(define-fun valid () Bool (and (<= 0 now) (<= now max-tick) (<= 0 duration) (<= duration (- max-tick now)) (<= now parent) (<= parent max-tick) (<= 0 sleep) (<= sleep (- max-tick now)) (<= now observed) (<= observed max-tick)))
(define-fun child () Int (+ now duration))
(define-fun wake () Int (+ now sleep))
(define-fun effective () Int (ite (< child parent) child parent))
; Valid addition cannot overflow or precede now.
(push) (assert valid) (assert (or (< child now) (> child max-tick))) (check-sat) (pop)
; Nested minimum cannot extend either deadline.
(push) (assert valid) (assert (or (> effective parent) (> effective child) (< effective now))) (check-sat) (pop)
(define-fun eligible-normal () Bool (and (distinct wake effective) (>= observed wake) (< observed effective)))
(define-fun eligible-timeout () Bool (and (distinct wake effective) (>= observed effective)))
; No normal event may be published before wake.
(push) (assert valid) (assert eligible-normal) (assert (< observed wake)) (check-sat) (pop)
; Normal and timeout publication are mutually exclusive (tie policy separate).
(push) (assert valid) (assert eligible-normal) (assert eligible-timeout) (check-sat) (pop)
; Mutant: unchecked duration addition can overflow.
(push) (assert (= now max-tick)) (assert (= duration 1)) (assert (> child max-tick)) (check-sat) (pop)
; Mutant: choose maximum of deadlines, extending parent.
(push) (assert valid) (assert (> child parent)) (check-sat) (pop)
; Tie exists; do not assign winner without conformance decision.
(push) (assert valid) (assert (= wake effective)) (check-sat) (pop)

; If the wake is strictly before deadline, its exact observation is eligible.
(push) (assert valid) (assert (< wake effective)) (assert (= observed wake)) (assert eligible-normal) (check-sat) (pop)
; If the deadline is strictly earlier than wake, timeout is eligible at it.
(push) (assert valid) (assert (< effective wake)) (assert (= observed effective)) (assert eligible-timeout) (assert (not eligible-normal)) (check-sat) (pop)
