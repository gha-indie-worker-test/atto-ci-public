; Inductive abstract handoff protocol, unsigned 64-bit epochs.
; Atomic transitions; no compiler, weak-memory, or allocator refinement claim.
(set-logic QF_BV)
(define-sort U () (_ BitVec 64))
(declare-const epoch U)
(declare-const ticket U)
(declare-const pending Bool)
(declare-const live Bool)
(declare-const owner Bool)
(declare-const action (_ BitVec 2))
(define-fun max () U #xffffffffffffffff)
(define-fun one () U #x0000000000000001)
(define-fun inv ((e U) (p Bool) (l Bool)) Bool
  (and (=> p (and (not l) (bvult e max)))))
(assert (inv epoch pending live))
(define-fun publish () Bool (and (= action #b00) (not pending) (not live) (bvult epoch max)))
(define-fun accept () Bool (and (= action #b01) pending (bvult epoch max) (= ticket (bvadd epoch one))))
(define-fun loan () Bool (and (= action #b10) (not pending) (not live)))
(define-fun retire () Bool (and (= action #b11) live (not pending)))
(define-fun ne () U (ite accept ticket epoch))
(define-fun np () Bool (or publish (and pending (not accept))))
(define-fun nl () Bool (or loan (and live (not retire))))
(define-fun no () Bool (ite accept (not owner) owner))
; UNSAT: invariant preserved for every admitted action or rejected stutter.
(push)(assert (not (inv ne np nl)))(check-sat)(pop)
; UNSAT: epoch cannot decrease or wrap.
(push)(assert (bvult ne epoch))(check-sat)(pop)
; UNSAT: publication never changes owner, admits live loan or wraps.
(push)(assert publish)(assert (or (distinct no owner) live (= epoch max)))(check-sat)(pop)
; UNSAT: acceptance requires exact next ticket and changes owner once.
(push)(assert accept)(assert (or np nl (= no owner) (distinct ne (bvadd epoch one))))(check-sat)(pop)
; UNSAT: immediately replaying the consumed ticket cannot be accepted.
(push)(assert accept)(assert (and np (bvult ne max) (= ticket (bvadd ne one))))(check-sat)(pop)
; UNSAT: saturation denies publication and acceptance.
(push)(assert (= epoch max))(assert (or publish accept))(check-sat)(pop)
; SAT: the final handoff reaches MAX without wrap.
(push)(assert (= epoch (bvsub max one)))(assert accept)(assert (= ne max))(check-sat)(pop)
; SAT: missing retirement guard admits publication with a live loan.
(push)(assert (= action #b00))(assert (not pending))(assert live)(assert (bvult epoch max))(assert (not publish))(check-sat)(pop)
; SAT: missing ticket validation admits a stale ticket.
(push)(assert (= action #b01))(assert pending)(assert (= ticket epoch))(assert (not accept))(check-sat)(pop)
; SAT: missing saturation check permits wrapping successor.
(push)(assert (= epoch max))(assert (= (bvadd epoch one) #x0000000000000000))(check-sat)(pop)
