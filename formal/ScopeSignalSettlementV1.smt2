; Serialized SC signal transitions, not a Rust/C11 weak-memory refinement.
(set-logic QF_LIA)
(declare-const initial Int)
(declare-const root Int)
(declare-const sibling Int)
(declare-const grandchild Int)
(declare-const first Int)
(declare-const second Int)
; phases: active=0, cancelled=1, exited=2. ops: cancel=0, exit=1.
(assert (and (<= 0 initial 2) (<= 0 root 2) (<= 0 sibling 2)
             (<= 0 grandchild 2) (<= 0 first 1) (<= 0 second 1)))
(define-fun step ((phase Int)(op Int)) Int
 (ite (= op 1) 2 (ite (= phase 0) 1 phase)))
(define-fun win ((phase Int)(op Int)) Int (ite (and (= op 0) (= phase 0)) 1 0))
(define-fun mid () Int (step initial first))
(define-fun end () Int (step mid second))
(define-fun wins () Int (+ (win initial first) (win mid second)))
(define-fun bad-win ((op Int)) Int (ite (= op 0) 1 0))
(define-fun bad-step ((phase Int)(op Int)) Int (ite (= op 0) 1 2))
(define-fun admits ((parent Int)(child Int)) Bool (and (= parent 0) (= child 0)))
; 1 monotonic phase across two arbitrary serialized transitions.
(push) (assert (or (< mid initial) (< end mid) (> end 2))) (check-sat) (pop)
; 2 no more than one successful cancellation.
(push) (assert (> wins 1)) (check-sat) (pop)
; 3 two cancellations against an initially active signal have exactly one winner.
(push) (assert (= initial 0)) (assert (= first 0)) (assert (= second 0)) (assert (not (= wins 1))) (check-sat) (pop)
; 4 exit is terminal, later cancellation cannot win.
(push) (assert (= first 1)) (assert (or (not (= end 2)) (not (= (win mid second) 0)))) (check-sat) (pop)
; 5 an already exited signal cannot win or change phase.
(push) (assert (= initial 2)) (assert (or (> wins 0) (not (= end 2)))) (check-sat) (pop)
; 6 local child cancellation closes descendant admission.
(push) (assert (= initial 0)) (assert (= first 0)) (assert (= root 0)) (assert (admits mid grandchild)) (check-sat) (pop)
; 7 cancellation of child does not affect a separate active sibling after child exit.
(push) (assert (= root 0)) (assert (= sibling 0)) (assert (= first 0)) (assert (= second 1)) (assert (not (admits root sibling))) (check-sat) (pop)
; 8 closed parent denies admission of a newly active child.
(push) (assert (> root 0)) (assert (admits root 0)) (check-sat) (pop)
; 9 feasible active cancellation followed by exit.
(push) (assert (= initial 0)) (assert (= first 0)) (assert (= second 1)) (assert (= wins 1)) (assert (= end 2)) (check-sat) (pop)
; 10 mutant: cancellation reports success even when already cancelled.
(push) (assert (= initial 0)) (assert (= first 0)) (assert (= second 0)) (assert (> (+ (bad-win first) (bad-win second)) 1)) (check-sat) (pop)
; 11 mutant: cancel after exit resurrects an exited phase.
(push) (assert (= initial 2)) (assert (= first 0)) (assert (< (bad-step initial first) initial)) (check-sat) (pop)
; 12 mutant: a child signal incorrectly seals its parent and sibling admission.
(push) (assert (= root 0)) (assert (= sibling 0)) (assert (= initial 0)) (assert (= first 0)) (assert (not (admits mid sibling))) (check-sat) (pop)
; Induction over any number of serialized cancel/exit calls from an active scope.
(declare-const phase Int)
(declare-const count Int)
(declare-const action Int)
(define-fun history ((p Int)(w Int)) Bool
 (and (<= 0 p 2) (<= 0 w 1) (=> (= p 0) (= w 0)) (=> (= p 1) (= w 1))))
(define-fun phase-next () Int (step phase action))
(define-fun count-next () Int (+ count (win phase action)))
(assert (<= 0 action 1))
; Base and induction: any serialized history has at most one winning cancellation.
(push) (assert (not (history 0 0))) (check-sat) (pop)
(push) (assert (history phase count)) (assert (not (history phase-next count-next))) (check-sat) (pop)
; Invariant is not vacuous; cancellation after exit cannot report success.
(push) (assert (history phase count)) (assert (= phase 2)) (assert (= action 0)) (assert (not (= count-next count))) (check-sat) (pop)
; Four competing calls with no intervening exit: one winner and cancelled phase.
(define-fun c1 () Int (step 0 0))
(define-fun c2 () Int (step c1 0))
(define-fun c3 () Int (step c2 0))
(define-fun c4 () Int (step c3 0))
(define-fun four-wins () Int (+ (win 0 0) (win c1 0) (win c2 0) (win c3 0)))
(push) (assert (or (not (= four-wins 1)) (not (= c4 1)))) (check-sat) (pop)
; Nonvacuity: active history, winning call, and exited-without-cancel history.
(push) (assert (history phase count)) (assert (= phase 0)) (assert (= action 0)) (assert (= count-next 1)) (check-sat) (pop)
(push) (assert (history phase count)) (assert (= phase 2)) (assert (= count 0)) (check-sat) (pop)
; Defective winner accounting increments on a repeated cancel.
(push) (assert (history phase count)) (assert (= phase 1)) (assert (= action 0)) (assert (not (history phase-next (+ count (bad-win action))))) (check-sat) (pop)
