; One selected child and aggregate exposure of all others. Atomic grant only.
; Int arithmetic describes the mathematical reference, not machine execution.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const limit Int)
(declare-const free Int)
(declare-const available Int)
(declare-const held Int)
(declare-const spent Int)
(declare-const others Int)
(declare-const x Int)
(define-fun max64 () Int 9223372036854775807)
(define-fun exposure () Int (+ available held spent))
(assert (and (<= 0 cap max64) (<= 0 limit cap)
             (>= free 0) (>= available 0) (>= held 0) (>= spent 0) (>= others 0)
             (= (+ free exposure others) cap) (<= exposure limit)))
; Guard intermediates fit before evaluating the prospective grant.
(push) (assert (or (> (+ available held) max64) (> exposure max64)
                   (< (- limit exposure) 0))) (check-sat) (pop)
; Subtraction-based admission is equivalent to mathematical addition.
(push) (assert (not (= (<= x (- limit exposure)) (<= (+ exposure x) limit)))) (check-sat) (pop)
; Under the guard, the committed update fits signed i64 and preserves all exposure.
(push) (assert (and (> x 0) (<= x free) (<= x (- limit exposure))))
(assert (or (< (- free x) 0) (> (+ available x) max64)
            (> (+ exposure x) limit)
            (not (= (+ (- free x) (+ available x) held spent others) cap)))) (check-sat) (pop)
; Counterexample: a prospective addition can overflow on rejected input.
(push) (assert (and (<= 1 x max64) (> (+ exposure x) max64))) (check-sat) (pop)
; Positive boundary witness: a full-width parent can safely grant its final unit.
(push) (assert (= cap max64)) (assert (= free 1)) (assert (= x 1))
(assert (<= x (- limit exposure))) (check-sat) (pop)
(reset)
(set-logic QF_LIA)
(declare-const free Int)
(declare-const a Int)
(declare-const b Int)
(assert (and (> free 0) (> a 0) (> b 0) (<= a free) (<= b free)))
; A stale shared snapshot permits two individually admissible grants to overspend.
(push) (assert (> (+ a b) free)) (check-sat) (pop)
; Rechecking the second grant against the committed remainder eliminates it.
(push) (assert (<= b (- free a))) (assert (> (+ a b) free)) (check-sat) (pop)
