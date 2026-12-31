; Local dependency scheduling and single-scratch rotation, abstract disjoint cells.
(set-logic QF_BV)
(declare-const a (_ BitVec 64))
(declare-const b (_ BitVec 64))
(declare-const c (_ BitVec 64))
(declare-const d (_ BitVec 64))
(declare-const e (_ BitVec 64))
; Chain: a<-b, b<-c, c<-d. Drain unused destinations before their sources.
(define-fun a1 () (_ BitVec 64) b)
(define-fun b1 () (_ BitVec 64) c)
(define-fun c1 () (_ BitVec 64) d)
; Cycle: a<-b, b<-c, c<-a. Save a and close with its old value.
(define-fun scratch () (_ BitVec 64) a)
(define-fun ca () (_ BitVec 64) b)
(define-fun cb () (_ BitVec 64) c)
(define-fun cc () (_ BitVec 64) scratch)
; second disjoint cycle reuses the scratch after closing the first.
(define-fun scratch2 () (_ BitVec 64) d)
(define-fun cd () (_ BitVec 64) e)
(define-fun ce () (_ BitVec 64) scratch2)
; 6 safety obligations.
(push)(assert (or (distinct a1 b) (distinct b1 c) (distinct c1 d)))(check-sat)(pop)
(push)(assert (distinct ca b))(check-sat)(pop)
(push)(assert (distinct cb c))(check-sat)(pop)
(push)(assert (distinct cc a))(check-sat)(pop)
(push)(assert (or (distinct cd e) (distinct ce d)))(check-sat)(pop)
(push)(assert (or (distinct ca b) (distinct cb c) (distinct cc a) (distinct cd e) (distinct ce d)))(check-sat)(pop)
; 3 controls: wrong chain order, clobbered pivot, premature scratch reuse.
(push)(assert (distinct b c))(assert (distinct c a1))(check-sat)(pop)
(push)(assert (distinct ca a))(check-sat)(pop)
(push)(assert (distinct scratch2 a))(check-sat)(pop)
