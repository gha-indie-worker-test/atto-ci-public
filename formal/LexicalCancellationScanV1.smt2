; SC monotone cancellation scan of a finite immutable ancestor chain.
; Pointwise obligations at an arbitrary visited ancestor; not a JMM/C11 proof.
(set-logic QF_LIA)
(declare-const start Int)
(declare-const finish Int)
(declare-const readAt Int)
(declare-const sealAt Int)
(declare-const depth Int)
(declare-const maxDepth Int)
(declare-const parentDepth Int)
(declare-const steps Int)
(assert (and (<= 0 start readAt finish) (<= 0 sealAt)))
(assert (and (<= 1 depth maxDepth) (<= 0 steps depth)))
(define-fun observedActive () Bool (< readAt sealAt))
; An accepted observation cannot hide a seal already completed before scan start.
(push) (assert observedActive) (assert (<= sealAt start)) (check-sat) (pop)
; A rejecting observation witnesses a seal by the scan end.
(push) (assert (not observedActive)) (assert (> sealAt finish)) (check-sat) (pop)
; A seal that completes after the scan cannot cause rejection.
(push) (assert (> sealAt finish)) (assert (not observedActive)) (check-sat) (pop)
; If accepted and subsequently sealed, a valid active point exists at scan start.
(push) (assert observedActive) (assert (<= sealAt finish)) (assert (not (< start sealAt))) (check-sat) (pop)
; Depth decreases exactly one on immutable parent traversal.
(push) (assert (> depth 1)) (assert (= parentDepth (- depth 1)))
(assert (not (and (<= 1 parentDepth) (< parentDepth depth)))) (check-sat) (pop)
; A descent from root to a new child cannot exceed the admitted maximum.
(push) (assert (< depth maxDepth)) (assert (> (+ depth 1) maxDepth)) (check-sat) (pop)
; A strictly decreasing chain of unit steps cannot exceed original depth.
(push) (assert (= parentDepth (- depth steps))) (assert (> parentDepth 0))
(assert (> (+ steps 1) depth)) (check-sat) (pop)
; Positive: concurrent cancellation after an ancestor read may coexist with acceptance.
(push) (assert observedActive) (assert (<= sealAt finish)) (check-sat) (pop)
; Negative: allowing stale cached active observation admits an already sealed ancestor.
(push) (declare-const cachedActive Bool) (assert cachedActive) (assert (< sealAt start)) (check-sat) (pop)
; Negative: dropping the depth admission guard permits overflow.
(push) (assert (= depth maxDepth)) (assert (> (+ depth 1) maxDepth)) (check-sat) (pop)
