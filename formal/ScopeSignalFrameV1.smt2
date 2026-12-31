; Four distinct scope identities, serialized atomic signal events.
; No concurrent memory-model or implementation refinement claim.
(set-logic QF_AUFLIA)
(declare-const phase (Array Int Int))
(declare-const wins (Array Int Int))
(declare-const target Int)
(declare-const observed Int)
(declare-const action Int)
; root=0, child=1, leaf=2, sibling=3. Active=0, cancelled=1, exited=2.
(define-fun valid ((p Int)(w Int)) Bool
 (and (<= 0 p 2) (<= 0 w 1) (=> (= p 0) (= w 0)) (=> (= p 1) (= w 1))))
(assert (and (<= 0 target 3) (<= 0 observed 3) (<= 0 action 1)))
(assert (and (valid (select phase 0) (select wins 0))
             (valid (select phase 1) (select wins 1))
             (valid (select phase 2) (select wins 2))
             (valid (select phase 3) (select wins 3))))
(define-fun old () Int (select phase target))
(define-fun next () Int (ite (= action 1) 2 (ite (= old 0) 1 old)))
(define-fun won () Int (ite (and (= action 0) (= old 0)) 1 0))
(define-fun pn () (Array Int Int) (store phase target next))
(define-fun wn () (Array Int Int) (store wins target (+ (select wins target) won)))
(define-fun admits ((p (Array Int Int))(i Int)) Bool
 (and (= (select p 0) 0) (= (select p i) 0) (=> (= i 2) (= (select p 1) 0))))
; 1. Each scope's local phase/winner invariant is preserved.
(push) (assert (not (valid (select pn observed) (select wn observed)))) (check-sat) (pop)
; 2. Exact scope identity frames all other signals and winner counts.
(push) (assert (distinct target observed))
(assert (or (distinct (select pn observed) (select phase observed))
            (distinct (select wn observed) (select wins observed)))) (check-sat) (pop)
; 3. Admission cannot revive after a signal or exit.
(push) (assert (not (admits phase observed))) (assert (admits pn observed)) (check-sat) (pop)
; 4. Child cancellation denies descendant admission.
(push) (assert (= target 1)) (assert (= action 0)) (assert (= old 0)) (assert (admits pn 2)) (check-sat) (pop)
; 5. Child cancellation does not seal an initially active root or sibling.
(push) (assert (= target 1)) (assert (= action 0)) (assert (admits phase 3))
(assert (or (not (admits pn 0)) (not (admits pn 3)))) (check-sat) (pop)
; 6. Root exit prevents all descendant admission.
(push) (assert (= target 0)) (assert (= action 1)) (assert (admits pn observed)) (check-sat) (pop)
; 7. Existing exited identities never win a later cancellation.
(push) (assert (= old 2)) (assert (= action 0)) (assert (distinct won 0)) (check-sat) (pop)
; 8. Feasible child-only cancellation with active sibling and blocked leaf.
(push) (assert (= target 1)) (assert (= action 0)) (assert (admits phase 2)) (assert (admits phase 3))
(assert (= won 1)) (assert (not (admits pn 2))) (assert (admits pn 3)) (check-sat) (pop)
; 9. Bad frame policy mutates root while cancelling child.
(push) (assert (= target 1)) (assert (= action 0)) (assert (admits phase 3))
(assert (not (admits (store pn 0 1) 3))) (check-sat) (pop)
; 10. Bad ancestor check admits leaf after child cancellation.
(push) (assert (= target 1)) (assert (= action 0)) (assert (admits phase 2))
(assert (and (= (select pn 0) 0) (= (select pn 2) 0))) (check-sat) (pop)
; 11. Bad duplicate accounting reports a second success.
(push) (assert (= old 1)) (assert (= action 0))
(assert (not (valid next (+ (select wins target) 1)))) (check-sat) (pop)
