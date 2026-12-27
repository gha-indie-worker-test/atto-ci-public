; Conditional discrete-clock service bound for a persistent ready-list target.
; Abstract successful first-ready dispatch; enforced opportunity budget assumed.
(set-logic QF_NIA)
(declare-const cap Int)
(declare-const gap Int)
(declare-const ahead Int)
(declare-const remaining Int)
(declare-const event Int)
(assert (and (> cap 0) (> gap 0)))
(assert (and (<= 0 ahead) (< ahead cap)))
(assert (and (<= 1 remaining) (<= remaining gap)))
; event 0: non-dispatch tick, 1: peer dispatch, 2: target dispatch.
; A tick without dispatch may remove one preceding actor, but never add one.
(declare-const removed Bool)
(assert (or (and (= event 0) (> remaining 1))
            (and (= event 1) (> ahead 0))
            (and (= event 2) (= ahead 0))))
(assert (=> removed (and (= event 0) (> ahead 0))))
(define-fun served () Bool (= event 2))
(define-fun nextAhead () Int (- ahead (ite (or (= event 1) removed) 1 0)))
(define-fun nextRemaining () Int (ite (= event 1) gap (- remaining 1)))
(define-fun potential () Int (+ (* ahead gap) remaining))
(define-fun nextPotential () Int (ite served 0 (+ (* nextAhead gap) nextRemaining)))
; 1. Positive initial rank with arbitrary positive capacity and gap.
(push) (assert (<= potential 0)) (check-sat) (pop)
; 2. Initial worst-case product bound.
(push) (assert (> potential (* cap gap))) (check-sat) (pop)
; 3. Every nonterminal tick preserves state range.
(push) (assert (not served)) (assert (or (< nextAhead 0) (>= nextAhead cap) (< nextRemaining 1) (> nextRemaining gap))) (check-sat) (pop)
; 4. Every tick (including terminal service) spends at least one credit.
(push) (assert (> nextPotential (- potential 1))) (check-sat) (pop)
; 5. Nonterminal potential remains positive.
(push) (assert (not served)) (assert (<= nextPotential 0)) (check-sat) (pop)
; 6. Budget boundary excludes non-dispatch ticks.
(push) (assert (= remaining 1)) (assert (= event 0)) (check-sat) (pop)
; 7. At head and last credit, the only allowed tick serves the target.
(push) (assert (= remaining 1)) (assert (= ahead 0)) (assert (not served)) (check-sat) (pop)
; 8. At any state an enabled dispatch exists, so the abstract rule is nonblocking.
(push) (assert (not (or (> ahead 0) (= ahead 0)))) (check-sat) (pop)
; Witness: maximum initial product is attainable, including one-slot lists.
(push) (assert (= ahead (- cap 1))) (assert (= remaining gap)) (assert (= potential (* cap gap))) (check-sat) (pop)
; Fault witness: resetting the budget without dispatch permits a nondecreasing rank.
(push) (assert (= event 0)) (assert (not removed)) (assert (>= (+ (* ahead gap) gap) potential)) (check-sat) (pop)
; Fault witness: peer dispatch with erroneous front requeue can fail to spend credit.
(push) (assert (= event 1)) (assert (>= (+ (* ahead gap) gap) potential)) (check-sat) (pop)
