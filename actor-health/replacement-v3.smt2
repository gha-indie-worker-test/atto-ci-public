; One logical actor, unbounded incarnations, preserve-child policy. Model
; one unique, never reused callback ticket per incarnation, one overlapping
; prior loan and one pending CONTROL notice. A replacement may coexist with
; predecessor cleanup but may not evict unpaid debt. A trusted runtime owns
; the notice and reoffers it to the new supervisor. Linearized transitions
; only. No scheduler fairness, storage disjointness or implementation proof.
(set-logic QF_LIA)
(declare-const g Int)       ; current incarnation
(declare-const parent Int)  ; supervisor epoch
(declare-const debt Bool)   ; outstanding preceding ticket g-1
(declare-const live Bool)   ; outstanding ticket g
(declare-const closed Bool)
(declare-const pending Bool)
(declare-const paid Int)    ; total ticket settlements
(declare-const acked Int)   ; total acknowledged notices
(declare-const ticket Int)  ; input callback generation or notice incarnation
(declare-const route Int)   ; input acknowledgement supervisor epoch
(declare-const op Int)
(define-fun bit ((x Bool)) Int (ite x 1 0))
(define-fun inv ((n Int)(s Int)(old Bool)(cur Bool)(dead Bool)(notice Bool)
                  (settled Int)(acks Int)) Bool
  (and (>= n 1) (>= s 1) (>= settled 0) (>= acks 0)
       (=> old (> n 1)) (=> notice dead)
       (= n (+ settled (bit old) (bit cur)))
       (= (+ (- n 1) (bit dead)) (+ acks (bit notice)))))
(push)
(assert (not (inv 1 1 false true false false 0 0)))
(check-sat)
(pop)
(assert (inv g parent debt live closed pending paid acked))
(define-fun panic () Bool (= op 0))
(define-fun restart () Bool (= op 1))
(define-fun adopt () Bool (= op 2))
(define-fun callback () Bool (= op 3))
(define-fun ack () Bool (= op 4))
(assert (or (and panic (not closed))
            (and restart closed (not pending) (not debt))
            adopt callback ack))
(define-fun curHit () Bool (and callback live (= ticket g)))
(define-fun oldHit () Bool (and callback debt (= ticket (- g 1))))
(define-fun deliver () Bool (and curHit (not closed)))
(define-fun accept () Bool (and ack pending (= route parent) (= ticket g)))
(define-fun G () Int (+ g (bit restart)))
(define-fun P () Int (+ parent (bit adopt)))
(define-fun D () Bool (ite restart live (and debt (not oldHit))))
(define-fun L () Bool (or restart (and live (not curHit))))
(define-fun C () Bool (and (not restart) (or closed panic)))
(define-fun N () Bool (or panic (and pending (not accept))))
(define-fun S () Int (+ paid (bit curHit) (bit oldHit)))
(define-fun A () Int (+ acked (bit accept)))
(push)
; Induction and event-specific noninterference. A stale callback can
; settle its own old loan exactly once without dispatching into the child.
(assert (not (and
  (inv G P D L C N S A)
  (=> restart (= G (+ g 1)))
  (=> adopt (and (= P (+ parent 1)) (= G g) (= D debt) (= L live)
                 (= C closed) (= N pending) (= S paid) (= A acked)))
  (=> callback (and (= deliver (and (= ticket g) live (not closed)))
                    (= G g) (= P parent) (= C closed) (= N pending)
                    (=> (distinct ticket g) (= L live))
                    (= (- S paid)
                       (ite (or (and live (= ticket g))
                                (and debt (= ticket (- g 1)))) 1 0))))
  (=> ack (= (- A acked) (ite (and pending (= route parent) (= ticket g)) 1 0))))))
(check-sat)
(pop)
; Positive guards rule out vacuity on important boundary cases.
(push)
(assert (and restart live (> parent 1) D L))
(check-sat)
(pop)
(push)
(assert (and oldHit live (not closed) (not deliver) (not D) L))
(check-sat)
(pop)
(push)
(assert (and ack pending (= ticket g) (> parent 1) (= route (- parent 1)) N))
(check-sat)
(pop)
(push)
(assert (and adopt pending N))
(check-sat)
(pop)
(push)
(assert (and callback (= ticket (- g 1)) (> g 1) (not debt) live (= S paid)))
(check-sat)
(pop)
