; Abstract checked-i64 actor accumulator. Admission order determines FIFO.
; No scheduler, compiler, or machine-code refinement is asserted here.
(set-logic QF_LIA)
(define-fun lo () Int (- 9223372036854775808))
(define-fun hi () Int 9223372036854775807)
(define-fun valid ((v Int)) Bool (and (<= lo v) (<= v hi)))
(declare-const initial Int)
(declare-const delta Int)
(assert (valid initial))
(assert (> delta 0))
(assert (<= delta hi))
(define-fun plus () Int (+ initial delta))
(define-fun minus () Int (- initial delta))
(define-fun plus-first-ok () Bool (and (valid plus) (valid (- plus delta))))
(define-fun minus-first-ok () Bool (and (valid minus) (valid (+ minus delta))))
; 1 Both successful orders conserve the initial total.
(push) (assert plus-first-ok) (assert minus-first-ok)
(assert (or (not (= (- plus delta) initial)) (not (= (+ minus delta) initial))))
(check-sat) (pop)
; 2 Positive-first safety precisely reduces to the checked intermediate bound.
(push) (assert (not (= plus-first-ok (<= plus hi)))) (check-sat) (pop)
; 3 Negative-first safety precisely reduces to the lower bound.
(push) (assert (not (= minus-first-ok (>= minus lo)))) (check-sat) (pop)
; 4 From zero either order is safe for every permitted positive delta.
(push) (assert (= initial 0)) (assert (or (not plus-first-ok) (not minus-first-ok)))
(check-sat) (pop)
; 5 The specific compiled negative fixture must panic only positive-first.
(push) (assert (= initial (- hi 1))) (assert (= delta 2))
(assert (or plus-first-ok (not minus-first-ok))) (check-sat) (pop)
; 6 The safe reverse fixture's two observed totals are fixed.
(push) (assert (= initial (- hi 1))) (assert (= delta 2))
(assert (or (not (= minus 9223372036854775804)) (not (= (+ minus delta) 9223372036854775806))))
(check-sat) (pop)
; 7 Non-panic in both orders iff both intermediate totals stay in range.
(push) (assert (not (= (and plus-first-ok minus-first-ok)
    (and (<= plus hi) (>= minus lo))))) (check-sat) (pop)
; Negative controls: find real counterexamples to incorrect properties.
; 8 Same net sum does not guarantee safe intermediate evaluation.
(push) (assert (not plus-first-ok)) (assert minus-first-ok) (check-sat) (pop)
; 9 Opposite boundary: negative first can fail while positive first succeeds.
(push) (assert plus-first-ok) (assert (not minus-first-ok)) (check-sat) (pop)
; 10 A valid final sum is insufficient to justify a wrapping/unchecked step.
(push) (assert (valid (- plus delta))) (assert (not (valid plus))) (check-sat) (pop)
