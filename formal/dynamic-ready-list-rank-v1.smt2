; Dynamic bounded ready-list rank, abstract atomic transition.
; A distinguished persistent eligible actor occurs exactly once.
; New or requeued actors append at tail, never insert before it.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const ahead Int)
(declare-const behind Int)
(declare-const event Int)
(assert (> cap 0))
(assert (and (>= ahead 0) (>= behind 0) (<= (+ ahead behind 1) cap)))
; 0: dispatch preceding peer and requeue; 1: dispatch preceding peer and retire
; 2: append new peer; 3: remove preceding peer; 4: remove following peer
; 5: dispatch distinguished actor (terminal observation); 6: stutter
(assert (and (<= 0 event) (<= event 6)))
(define-fun beforeDispatch () Bool (and (or (= event 0) (= event 1)) (> ahead 0)))
(define-fun append () Bool (and (= event 2) (< (+ ahead behind 1) cap)))
(define-fun removeBefore () Bool (and (= event 3) (> ahead 0)))
(define-fun removeAfter () Bool (and (= event 4) (> behind 0)))
(define-fun service () Bool (and (= event 5) (= ahead 0)))
(define-fun nextAhead () Int (- ahead (ite (or beforeDispatch removeBefore) 1 0)))
(define-fun nextBehind () Int (+ behind (ite (or append (and beforeDispatch (= event 0))) 1 0) (ite removeAfter (- 1) 0)))
; Invariant preserved until target dispatch (terminal).
(push) (assert (not service)) (assert (or (< nextAhead 0) (< nextBehind 0) (> (+ nextAhead nextBehind 1) cap))) (check-sat) (pop)
; Initial distance bounded by cap-1.
(push) (assert (or (< ahead 0) (>= ahead cap))) (check-sat) (pop)
; Every other-actor successful dispatch decreases rank exactly one.
(push) (assert beforeDispatch) (assert (distinct nextAhead (- ahead 1))) (check-sat) (pop)
; Arrival at tail does not increase distance.
(push) (assert append) (assert (distinct nextAhead ahead)) (check-sat) (pop)
; Retirement / removal never increases distance.
(push) (assert (or removeBefore removeAfter)) (assert (> nextAhead ahead)) (check-sat) (pop)
; No modeled nonterminal event can increase rank.
(push) (assert (not service)) (assert (> nextAhead ahead)) (check-sat) (pop)
; With target at head, a successful dispatch cannot select another actor.
(push) (assert (= ahead 0)) (assert beforeDispatch) (check-sat) (pop)
; Every actual dispatch of any actor either reduces rank or serves target.
(push) (assert (or beforeDispatch service)) (assert (not service)) (assert (>= nextAhead ahead)) (check-sat) (pop)
; Witness: stutter at positive rank, hence no unconditional liveness.
(push) (assert (> ahead 0)) (assert (= event 6)) (assert (= nextAhead ahead)) (check-sat) (pop)
; Witness: wrong insertion before target can increase rank.
(push) (assert (< (+ ahead behind 1) cap)) (assert (> (+ ahead 1) ahead)) (check-sat) (pop)
; Witness: wrong requeue at front can fail to decrease rank.
(push) (assert beforeDispatch) (assert (= (+ nextAhead 1) ahead)) (check-sat) (pop)
