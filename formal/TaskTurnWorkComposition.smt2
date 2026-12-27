; Typed abstract work accounting, not a compiler refinement or WCET proof.
(set-logic QF_LIA)
(declare-const local Int)
(declare-const boundA Int)
(declare-const boundB Int)
(declare-const actualA Int)
(declare-const actualB Int)
(declare-const heightA Int)
(declare-const heightB Int)
(declare-const depth Int)
(declare-const rank Int)
(declare-const nextRank Int)
(declare-const spent Int)
(define-fun cap () Int 1000000)
(define-fun cost () Int (+ local boundA boundB))
(define-fun actual () Int (+ local actualA actualB))
(define-fun duplicateCost () Int (+ local boundA boundA))
(define-fun height () Int (+ 1 (ite (> heightA heightB) heightA heightB)))
(assert (and (<= 1 local cap) (<= 1 boundA cap) (<= 1 boundB cap)
 (<= 0 actualA boundA) (<= 0 actualB boundB)
 (<= 1 heightA 64) (<= 1 heightB 64) (<= 1 depth 64)
 (<= 1 rank 8388608) (<= 0 nextRank) (< nextRank rank)
 (<= 0 spent cap)))
; Compositional bound sums all occurrences, not distinct callees.
(push) (assert (> actual cost)) (check-sat) (pop)
; Admission under the cap preserves the actual bound.
(push) (assert (<= cost cap)) (assert (> actual cap)) (check-sat) (pop)
; Two calls of a shared callee cannot cost more than their two charges.
(push) (assert (= boundB boundA)) (assert (> actual duplicateCost)) (check-sat) (pop)
; Accepted height includes either shared-tail height on any path.
(push) (assert (<= (+ depth height -1) 64))
(assert (or (> (+ depth heightA) 64) (> (+ depth heightB) 64))) (check-sat) (pop)
; Each step spends no more than the conservative remaining-rank credit.
(push) (assert (> (+ spent (* nextRank 1000000)) (* rank 1000000))) (check-sat) (pop)
; Maximum abstract credit fits an unsigned 64-bit receipt.
(push) (assert (> (* rank 1000000) 18446744073709551615)) (check-sat) (pop)
; Overbudget composition cannot be admitted.
(push) (assert (> cost cap)) (assert (<= cost cap)) (check-sat) (pop)
; Nonvacuity and omission witnesses.
(push) (assert (= actual cost)) (assert (<= cost cap)) (check-sat) (pop)
(push) (assert (= boundA boundB)) (assert (= actual cost))
(assert (> actual (+ local boundA))) (check-sat) (pop)
(push) (assert (> cost cap)) (check-sat) (pop)
(push) (assert (= rank 8388608)) (assert (= (* rank 1000000) 8388608000000)) (check-sat) (pop)
