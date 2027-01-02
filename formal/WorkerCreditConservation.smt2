; Abstract arbitrary-size worker accounting; not a runtime refinement.
; Physical credit is held by both running and cancelled-but-live workers.
(set-logic QF_LIA)
(declare-const lanes Int)
(declare-const cap Int)
(declare-const idle Int)
(declare-const running Int)
(declare-const cancelled Int)
(declare-const op Int)
(define-fun inv ((i Int) (r Int) (c Int)) Bool
  (and (>= i 0) (>= r 0) (>= c 0) (= (+ i r c) lanes) (<= (+ r c) cap)))
; 0 admit, 1 cancel, 2 running exit, 3 cancelled exit; otherwise stutter.
(define-fun admit () Bool (and (= op 0) (> idle 0) (< (+ running cancelled) cap)))
(define-fun cancel () Bool (and (= op 1) (> running 0)))
(define-fun exit-run () Bool (and (= op 2) (> running 0)))
(define-fun exit-cancel () Bool (and (= op 3) (> cancelled 0)))
(define-fun accepted () Bool (or admit cancel exit-run exit-cancel))
(define-fun next-idle () Int (+ idle (ite admit (- 1) 0) (ite (or exit-run exit-cancel) 1 0)))
(define-fun next-running () Int (+ running (ite admit 1 0) (ite (or cancel exit-run) (- 1) 0)))
(define-fun next-cancelled () Int (+ cancelled (ite cancel 1 0) (ite exit-cancel (- 1) 0)))
(define-fun physical () Int (+ running cancelled))
(define-fun physical-next () Int (+ next-running next-cancelled))
(assert (>= lanes 0))
(assert (>= cap 0))
; Initial state, inductive preservation and conservation of credits.
(push)(assert (not (inv lanes 0 0)))(check-sat)(pop)
(assert (inv idle running cancelled))
(push)(assert (not (inv next-idle next-running next-cancelled)))(check-sat)(pop)
(push)(assert cancel)(assert (distinct physical-next physical))(check-sat)(pop)
(push)(assert (or exit-run exit-cancel))(assert (distinct physical-next (- physical 1)))(check-sat)(pop)
(push)(assert admit)(assert (distinct physical-next (+ physical 1)))(check-sat)(pop)
(push)(assert (= physical cap))(assert admit)(check-sat)(pop)
(push)(assert (not accepted))(assert (or (distinct idle next-idle) (distinct running next-running) (distinct cancelled next-cancelled)))(check-sat)(pop)
(push)(assert (= cancelled 0))(assert exit-cancel)(check-sat)(pop)
(push)(assert (= running 0))(assert cancel)(check-sat)(pop)
; Reachable transition witnesses (non-vacuity for every operation).
(push)(assert admit)(check-sat)(pop)
(push)(assert cancel)(check-sat)(pop)
(push)(assert exit-run)(check-sat)(pop)
(push)(assert exit-cancel)(check-sat)(pop)
; Mutant 1: count only logical running work on admission.
(push)(assert (= op 0))(assert (> idle 0))(assert (< running cap))(assert (> (+ physical 1) cap))(check-sat)(pop)
; Mutant 2: cancellation refunds credit before physical exit.
(push)(assert cancel)(assert (distinct (+ (- running 1) cancelled) physical))(check-sat)(pop)
; Mutant 3: allow an exit to refund credit with no live cancelled worker.
(push)(assert (= op 3))(assert (= cancelled 0))(assert (not (inv (+ idle 1) running (- cancelled 1))))(check-sat)(pop)
