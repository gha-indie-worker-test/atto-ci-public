; Candidate single-value storage/lifetime model. Atomic, serialized transitions.
; phase: 0 running, 1 suspended, 2 retired; storage: 0 stack, 1 continuation, 2 heap.
; op: 0 borrow, 1 release, 2 suspend, 3 resume, 4 promote to heap, 5 retire.
; Conservative profile: no new borrow or promotion during suspension; no suspend
; with outstanding loans; a stack value live across suspension moves to continuation.
; No claim about implementation, nested loans, cancellation scheduling or physical memory.
(set-logic QF_LIA)
(declare-const phase Int)
(declare-const storage Int)
(declare-const loans Int)
(declare-const op Int)
(declare-const owner Int)
(declare-const caller Int)
(define-fun invariant ((p Int) (s Int) (l Int)) Bool
  (and (<= 0 p 2) (<= 0 s 2) (<= 0 l)
       (=> (= p 1) (and (distinct s 0) (= l 0)))
       (=> (= p 2) (= l 0))))
(assert (invariant phase storage loans))
(assert (<= 0 op 5))
(define-fun own () Bool (= caller owner))
(define-fun active () Bool (and own (= phase 0)))
(define-fun borrow () Bool (and active (= op 0)))
(define-fun release () Bool (and active (= op 1) (> loans 0)))
(define-fun suspend () Bool (and active (= op 2) (= loans 0)))
(define-fun resume () Bool (and own (= phase 1) (= op 3)))
(define-fun promote () Bool (and active (= op 4) (= loans 0) (distinct storage 2)))
(define-fun retire () Bool (and own (distinct phase 2) (= op 5) (= loans 0)))
(define-fun nextPhase () Int (ite retire 2 (ite suspend 1 (ite resume 0 phase))))
(define-fun nextStorage () Int (ite promote 2 (ite (and suspend (= storage 0)) 1 storage)))
(define-fun nextLoans () Int (ite borrow (+ loans 1) (ite release (- loans 1) loans)))
(define-fun changed () Bool (or (distinct nextPhase phase) (distinct nextStorage storage) (distinct nextLoans loans)))
; Inductive invariant, retirement absorbing, owner-local transitions.
(push)(assert (not (invariant nextPhase nextStorage nextLoans)))(check-sat)(pop)
(push)(assert (= phase 2))(assert changed)(check-sat)(pop)
(push)(assert (not own))(assert changed)(check-sat)(pop)
; No live borrow can cross a relocation or retirement/suspension boundary.
(push)(assert (> loans 0))(assert (or (distinct nextStorage storage) (distinct nextPhase phase)))(check-sat)(pop)
; Suspend-live stack values move to continuation, not native frame storage.
(push)(assert suspend)(assert (= storage 0))(assert (or (distinct nextPhase 1) (distinct nextStorage 1)))(check-sat)(pop)
; Denied operations preserve all state.
(push)(assert (not (or borrow release suspend resume promote retire)))(assert changed)(check-sat)(pop)
; A release at zero is denied; retire cannot consume outstanding loans.
(push)(assert (= op 1))(assert (= loans 0))(assert changed)(check-sat)(pop)
(push)(assert (= op 5))(assert (> loans 0))(assert changed)(check-sat)(pop)
; Feasible transitions and controls distinguish incorrect alternatives.
(push)(assert own)(assert (= phase 0))(assert (= storage 0))(assert (= loans 0))(assert (= op 2))(assert (= nextPhase 1))(assert (= nextStorage 1))(check-sat)(pop)
(push)(assert own)(assert (= phase 0))(assert (= storage 0))(assert (= loans 1))(assert (= op 2))(assert (not changed))(check-sat)(pop)
(push)(assert own)(assert (= phase 0))(assert (= storage 1))(assert (= loans 0))(assert (= op 4))(assert (= nextStorage 2))(check-sat)(pop)
(push)(assert own)(assert (= phase 1))(assert (= storage 2))(assert (= op 3))(assert (= nextPhase 0))(assert (= nextStorage 2))(check-sat)(pop)
(push)(assert own)(assert (= phase 1))(assert (= op 5))(assert (= nextPhase 2))(check-sat)(pop)
