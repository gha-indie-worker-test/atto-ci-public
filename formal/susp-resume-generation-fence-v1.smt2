; Abstract one-shot resume/cancel arbitration with generation and ticket fences.
; No production implementation refinement or scheduler liveness claim.
(set-logic QF_LIA)
(declare-const generation Int)
(declare-const ticket Int)
(declare-const incomingGeneration Int)
(declare-const incomingTicket Int)
(declare-const phase Int)
(declare-const kind Int)
(declare-const cleanup Int)
; phase 0 running, 1 parked, 2 terminal. kind 0 resume, 1 cancel.
(assert (and (<= 0 generation) (<= 0 ticket) (<= 0 incomingGeneration) (<= 0 incomingTicket)))
(assert (and (<= 0 phase) (<= phase 2) (<= 0 kind) (<= kind 1)))
(assert (= cleanup (ite (= phase 2) 1 0)))
(define-fun matches () Bool (and (= generation incomingGeneration) (= ticket incomingTicket)))
(define-fun resume () Bool (and matches (= phase 1) (= kind 0)))
(define-fun cancel () Bool (and matches (< phase 2) (= kind 1)))
(define-fun nextPhase () Int (ite cancel 2 (ite resume 0 phase)))
(define-fun nextCleanup () Int (+ cleanup (ite cancel 1 0)))
; A stale generation or stale ticket cannot affect current invocation.
(push)(assert (not matches))(assert (or (distinct nextPhase phase) (distinct nextCleanup cleanup)))(check-sat)(pop)
; Terminal state absorbs both operations.
(push)(assert (= phase 2))(assert (or (distinct nextPhase 2) (distinct nextCleanup 1)))(check-sat)(pop)
; No second resume after one successful resume without a new park.
(push)(assert resume)(assert (= nextPhase 1))(check-sat)(pop)
; Cancellation wins if linearized before resume; terminal never resumes.
(push)(assert cancel)(assert (and (= nextPhase 1) matches))(check-sat)(pop)
; Cleanup occurs once and only on transition to terminal.
(push)(assert (distinct nextCleanup (ite (= nextPhase 2) 1 0)))(check-sat)(pop)
; A valid ready-running cancellation is reachable.
(push)(assert matches)(assert (= phase 0))(assert (= kind 1))(assert (= nextPhase 2))(check-sat)(pop)
; A matching pending continuation can resume.
(push)(assert matches)(assert (= phase 1))(assert (= kind 0))(assert (= nextPhase 0))(check-sat)(pop)
; An obsolete ticket is actually rejected while parked.
(push)(assert (= generation incomingGeneration))(assert (distinct ticket incomingTicket))(assert (= phase 1))(assert (= kind 0))(assert (= nextPhase 1))(check-sat)(pop)
