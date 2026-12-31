; Serialized abstract count refinement, not a production runtime proof.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const epoch Int)
(declare-const presented Int)
(declare-const mode Int) ; 0 open, 1 drain, 2 abort
(declare-const op Int) ; 0 admit, 1 dispatch, 2 process, 3 persist, 4 ack, 5 fail, 6 close, 7 abort, 8 retire processed, 9 retire durable, 10 retire running, 11 restart
(declare-const a Int)
(declare-const q Int)
(declare-const r Int)
(declare-const p Int)
(declare-const d Int)
(declare-const x Int) ; terminal dispositions, not success receipts
(define-fun pending () Int (+ q r p d))
(assert (and (> cap 0) (> epoch 0) (<= 0 mode 2) (<= 0 op 11)
  (<= 0 q) (<= 0 r 1) (<= 0 p) (<= 0 d) (<= 0 x)
  (= a (+ pending x)) (<= pending cap) (=> (= mode 2) (= q 0))))
(define-fun current () Bool (= presented epoch))
(define-fun admit () Bool (and current (= op 0) (= mode 0) (< pending cap)))
(define-fun dispatch () Bool (and current (= op 1) (distinct mode 2) (> q 0) (= r 0)))
(define-fun process () Bool (and current (= op 2) (> r 0)))
(define-fun persist () Bool (and current (= op 3) (distinct mode 2) (> p 0)))
(define-fun ack () Bool (and current (= op 4) (distinct mode 2) (> d 0)))
(define-fun fail () Bool (and current (> r 0) (or (= op 5) (and (= op 10) (= mode 2)))))
(define-fun close () Bool (and current (= op 6) (= mode 0)))
(define-fun abort () Bool (and current (= op 7) (distinct mode 2)))
(define-fun retireP () Bool (and current (= op 8) (= mode 2) (> p 0)))
(define-fun retireD () Bool (and current (= op 9) (= mode 2) (> d 0)))
(define-fun restart () Bool (and current (= op 11) (distinct mode 0) (= pending 0)))
(define-fun a2 () Int (+ a (ite admit 1 0)))
(define-fun q2 () Int (ite abort 0 (+ q (ite admit 1 0) (ite dispatch -1 0))))
(define-fun r2 () Int (+ r (ite dispatch 1 0) (ite (or process fail) -1 0)))
(define-fun p2 () Int (+ p (ite process 1 0) (ite (or persist retireP) -1 0)))
(define-fun d2 () Int (+ d (ite persist 1 0) (ite (or ack retireD) -1 0)))
(define-fun x2 () Int (+ x (ite abort q 0) (ite (or ack fail retireP retireD) 1 0)))
(define-fun mode2 () Int (ite restart 0 (ite abort 2 (ite close 1 mode))))
(define-fun epoch2 () Int (+ epoch (ite restart 1 0)))
(define-fun pending2 () Int (+ q2 r2 p2 d2))
; Inductive invariant for arbitrary integer capacities and counts.
(push)(assert (not (and (<= 0 q2) (<= 0 r2 1) (<= 0 p2) (<= 0 d2) (<= 0 x2)
  (= a2 (+ pending2 x2)) (<= pending2 cap) (=> (= mode2 2) (= q2 0)))))(check-sat)(pop)
; Stale events are inert.
(push)(assert (not current))(assert (or (distinct a a2) (distinct q q2) (distinct r r2) (distinct p p2) (distinct d d2) (distinct x x2) (distinct mode mode2) (distinct epoch epoch2)))(check-sat)(pop)
; No new admissions after close or abort, no restart with liabilities.
(push)(assert (distinct mode 0))(assert admit)(check-sat)(pop)
(push)(assert (> pending 0))(assert restart)(check-sat)(pop)
; No acknowledgement before persistence or after abort.
(push)(assert (or (= d 0) (= mode 2)))(assert ack)(check-sat)(pop)
; Processing cannot release the outstanding obligation.
(push)(assert process)(assert (distinct pending pending2))(check-sat)(pop)
; After closing ingress, the rank never increases until restart.
(push)(assert (distinct mode 0))(assert (not restart))(assert (> (+ (* 4 q2) (* 3 r2) (* 2 p2) d2) (+ (* 4 q) (* 3 r) (* 2 p) d)))(check-sat)(pop)
; A productive discharge strictly decreases the rank (no fairness claim).
(push)(assert (or dispatch process persist ack fail retireP retireD (and abort (> q 0))))(assert (>= (+ (* 4 q2) (* 3 r2) (* 2 p2) d2) (+ (* 4 q) (* 3 r) (* 2 p) d)))(check-sat)(pop)
; Nonvacuity: acknowledge, abort queued DATA, and restart are reachable in the transition relation.
(push)(assert ack)(check-sat)(pop)
(push)(assert abort)(assert (> q 0))(check-sat)(pop)
(push)(assert restart)(check-sat)(pop)
; Mutation witnesses: premature ack, early restart, lost discard accounting.
(push)(assert current)(assert (= op 4))(assert (= d 0))(assert (> p 0))(assert (distinct mode 2))(check-sat)(pop)
(push)(assert current)(assert (= op 11))(assert (distinct mode 0))(assert (> pending 0))(check-sat)(pop)
(push)(assert abort)(assert (> q 0))(assert (distinct a2 (+ pending2 x)))(check-sat)(pop)
