; Conditional termination of a serialized framing broker for a finite admitted
; byte sequence. Remaining counts unread source bytes, not live OS input.
; Record acknowledgement and EOF are explicit broker transitions. No claims
; about fairness, blocked IO, scheduler progress or concrete implementation refinement.
(set-logic QF_LIA)
(declare-const remaining Int)
(declare-const ready Bool)
(declare-const ended Bool)
(declare-const failed Bool)
(declare-const consumed Int)
(declare-const nextReady Bool)
(declare-const nextFailed Bool)
(define-fun valid ((r Int) (a Bool) (e Bool) (f Bool)) Bool
  (and (>= r 0) (=> e (= r 0)) (=> f (not a))))
(define-fun rank ((r Int) (a Bool) (e Bool)) Int
  (+ (* 3 r) (ite e 0 2) (ite a 1 0)))
(define-fun terminal ((a Bool) (e Bool) (f Bool)) Bool
  (or f (and e (not a))))
(assert (valid remaining ready ended failed))
; Natural-valued ranking measure.
(push)
(assert (< (rank remaining ready ended) 0))
(check-sat)
(pop)
; Feed a nonempty tail: real framing contract consumes at least one byte.
; A resulting record and sticky quota failure are mutually exclusive.
(push)
(assert (and (not ready) (not ended) (not failed) (> remaining 0)))
(assert (and (<= 1 consumed) (<= consumed remaining) (=> nextFailed (not nextReady))))
(assert (or (not (valid (- remaining consumed) nextReady false nextFailed))
            (>= (rank (- remaining consumed) nextReady false) (rank remaining ready ended))))
(check-sat)
(pop)
; Acknowledge: clear a ready record, preserving unread tail and EOF phase.
(push)
(assert (and ready (not failed)))
(assert (or (not (valid remaining false ended failed))
            (>= (rank remaining false ended) (rank remaining ready ended))))
(check-sat)
(pop)
; Finish after finite source exhaustion: set EOF phase, optionally emit final
; record or fail quota. Final record still needs exactly one acknowledgement.
(push)
(assert (and (= remaining 0) (not ready) (not ended) (not failed)))
(assert (=> nextFailed (not nextReady)))
(assert (or (not (valid 0 nextReady true nextFailed))
            (>= (rank 0 nextReady true) (rank remaining ready ended))))
(check-sat)
(pop)
; Every valid nonterminal state admits at least one abstract progress rule.
(push)
(assert (not (terminal ready ended failed)))
(assert (not (or ready
                 (and (not ready) (not ended) (> remaining 0))
                 (and (not ready) (not ended) (= remaining 0)))))
(check-sat)
(pop)
; Initial rank for N bytes is exactly 3*N+2, so under these rules no
; finite-source internal progress trace exceeds that many transitions.
(push)
(assert (and (not ready) (not ended) (not failed)))
(assert (not (= (rank remaining ready ended) (+ (* 3 remaining) 2))))
(check-sat)
(pop)
; Negative control: accepting zero consumption can repeat the state.
(push)
(assert (and (> remaining 0) (not ready) (not ended) (not failed) (= consumed 0)))
(assert (>= (rank (- remaining consumed) false false) (rank remaining ready ended)))
(check-sat)
(pop)
; Negative control: acknowledging without clearing ready permits a loop.
(push)
(assert (and ready (not failed)))
(assert (>= (rank remaining true ended) (rank remaining ready ended)))
(check-sat)
(pop)
; Negative control: a finish that forgets EOF phase can repeat forever.
(push)
(assert (and (= remaining 0) (not ready) (not ended) (not failed)))
(assert (>= (rank 0 false false) (rank remaining ready ended)))
(check-sat)
(pop)
