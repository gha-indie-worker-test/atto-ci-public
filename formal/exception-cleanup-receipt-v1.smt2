; Abstract ordered cleanup receipt protocol. Not a production concurrency proof.
; Events: claim=0, success=1, failure=2, cancellation=3, idle=4.
; Receipt identity is invocation + generation + slot, not pointer identity.
(set-logic AUFLIA)
(set-option :timeout 10000)
(declare-const n Int)
(declare-const invocation Int)
(declare-const generation Int)
(declare-const original Int)
(declare-const event Int)
(declare-const receipt_invocation Int)
(declare-const receipt_generation Int)
(declare-const receipt_slot Int)
(declare-const cursor Int)
(declare-const running Bool)
(declare-const cancelled Bool)
(declare-const primary Int)
(declare-const ledger (Array Int Int))
(assert (and (<= 0 n) (<= 0 event 4)))
(define-fun inv ((k Int) (r Bool) (p Int) (d (Array Int Int))) Bool
  (and (<= 0 k n) (=> r (< k n)) (= p original)
       (forall ((j Int))
         (ite (and (<= 0 j) (< j k))
              (or (= (select d j) 1) (= (select d j) 2))
              (= (select d j) 0)))))
; 1: initial state, before any claim.
(push) (assert (not (inv 0 false original ((as const (Array Int Int)) 0)))) (check-sat) (pop)
(assert (inv cursor running primary ledger))
(define-fun claim () Bool (and (= event 0) (not running) (< cursor n)))
(define-fun matching () Bool (and (= receipt_invocation invocation)
                                  (= receipt_generation generation)
                                  (= receipt_slot cursor)))
(define-fun settle () Bool (and (or (= event 1) (= event 2)) running matching))
(define-fun next_cursor () Int (ite settle (+ cursor 1) cursor))
(define-fun next_running () Bool (ite claim true (ite settle false running)))
(define-fun next_primary () Int primary)
(define-fun next_cancelled () Bool (or cancelled (= event 3)))
(define-fun next_ledger () (Array Int Int)
  (ite settle (store ledger cursor (ite (= event 1) 1 2)) ledger))
(define-fun deliverable () Bool (and (= cursor n) (not running)))
(define-fun next_deliverable () Bool (and (= next_cursor n) (not next_running)))
(define-fun rank ((k Int) (r Bool)) Int (- (* 2 (- n k)) (ite r 1 0)))
; 2: invariant preserved for arbitrary array size and slot.
(push) (assert (not (inv next_cursor next_running next_primary next_ledger))) (check-sat) (pop)
; 3: reentrant claim cannot start an already running cleanup.
(push) (assert running) (assert claim) (check-sat) (pop)
; 4: wrong invocation, generation or slot cannot retire an obligation.
(push) (assert (or (= event 1) (= event 2)))
(assert (or (distinct receipt_invocation invocation) (distinct receipt_generation generation)
            (distinct receipt_slot cursor)))
(assert (or settle (distinct next_cursor cursor) (distinct next_ledger ledger)
            (distinct next_running running))) (check-sat) (pop)
; 5: a previously settled slot cannot be settled again.
(push) (assert settle) (assert (distinct (select ledger cursor) 0)) (check-sat) (pop)
; 6: valid completion advances exactly once, records actual outcome.
(push) (assert settle)
(assert (or (distinct next_cursor (+ cursor 1)) next_running
            (distinct (select next_ledger cursor) (ite (= event 1) 1 2)))) (check-sat) (pop)
; 7: cancellation latches intent but does not erase pending/running cleanup.
(push) (assert (= event 3))
(assert (or (not next_cancelled) (distinct next_cursor cursor)
            (distinct next_running running) (distinct next_ledger ledger))) (check-sat) (pop)
; 8: cleanup failure is recorded independently of original logical identity.
(push) (assert settle) (assert (= event 2))
(assert (or (distinct next_primary original) (distinct (select next_ledger cursor) 2))) (check-sat) (pop)
; 9: once latched, cancellation cannot be lost on a completion or retry.
(push) (assert cancelled) (assert (not next_cancelled)) (check-sat) (pop)
; 10: no deliverable state can have an unretired cleanup.
(push) (assert next_deliverable) (declare-const missing Int)
(assert (and (<= 0 missing) (< missing n) (= (select next_ledger missing) 0))) (check-sat) (pop)
; 11: progress rank decreases for each valid claim or settlement.
(push) (assert (or claim settle))
(assert (not (< (rank next_cursor next_running) (rank cursor running)))) (check-sat) (pop)
; 12: completed ledger is absorbing except cancellation intent.
(push) (assert deliverable)
(assert (or claim settle (not next_deliverable) (distinct next_ledger ledger)
            (distinct next_primary primary))) (check-sat) (pop)
; 13: a valid failed settlement after cancellation remains executable.
(push) (assert cancelled) (assert running) (assert (= event 2)) (assert matching)
(assert (not settle)) (check-sat) (pop)
; SAT witnesses: claim, successful settlement, failed settlement after cancellation,
; stale generation while running, cancellation while running, final delivery.
(push) (assert (= n 1)) (assert (= cursor 0)) (assert (not running)) (assert claim) (check-sat) (pop)
(push) (assert (= event 1)) (assert settle) (check-sat) (pop)
(push) (assert (= event 2)) (assert cancelled) (assert settle) (check-sat) (pop)
(push) (assert (= event 1)) (assert running) (assert (distinct receipt_generation generation)) (assert (not settle)) (check-sat) (pop)
(push) (assert (= event 3)) (assert running) (assert next_cancelled) (check-sat) (pop)
(push) (assert (= n 1)) (assert (= cursor 0)) (assert settle) (assert next_deliverable) (check-sat) (pop)
