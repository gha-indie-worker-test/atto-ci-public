; Integer abstraction of the decimal length-framed descriptor cursor.
; This proves bounds and strict progress of each admitted field, not UTF-8
; validity, decoder refinement, or uniqueness of decimal encodings.
(set-logic QF_LIA)
(declare-const total Int)
(declare-const pos Int)
(declare-const digits Int)
(declare-const size Int)
(define-fun body () Int (+ pos digits 1))
(define-fun next () Int (+ body size))
(define-fun input () Bool (and (<= 0 total) (<= total 1048576) (<= 0 pos) (<= pos total) (<= 1 digits) (<= digits 6) (<= 0 size) (<= size 262144)))
(define-fun admitted () Bool (and input (<= next total)))
; Admitted field preserves cursor bounds and makes progress, including empty strings.
(push)
(assert admitted)
(assert (not (and (< pos next) (<= 0 body) (<= body next) (<= next total))))
(check-sat)
(pop)
; Missing bytes cannot pass the length guard.
(push)
(assert admitted)
(assert (> size (- total body)))
(check-sat)
(pop)
; All cursor arithmetic fits signed 32-bit even before the admission test.
(push)
(assert input)
(assert (or (< body 0) (< next 0) (> next 2147483647)))
(check-sat)
(pop)
; Mutation controls: omitting the bound admits truncated fields.
(push)
(assert input)
(assert (> next total))
(check-sat)
(pop)
; Checking body only is insufficient.
(push)
(assert input)
(assert (<= body total))
(assert (> next total))
(check-sat)
(pop)
; Failing to advance over the prefix can stall on an empty field.
(push)
(assert admitted)
(assert (= (+ pos size) pos))
(check-sat)
(pop)
