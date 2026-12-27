; MODEL_ONLY: single owner, arbitrary nonnegative integer reader count.
; Assumes authenticated loan acquire/release transitions, not compiler refinement.
; Expected checks in order: unsat unsat unsat unsat unsat sat sat sat.
; Scope exit must actually perform the release; no CFG or runtime proof here.
(set-logic QF_LIA)
(declare-const r Int)
(declare-const w Bool)
(declare-const live Bool)
(declare-const r2 Int)
(declare-const w2 Bool)
(declare-const live2 Bool)
(define-fun invariant ((n Int) (exclusive Bool) (owner Bool)) Bool
  (and (>= n 0) (=> exclusive (= n 0))
       (=> (not owner) (and (= n 0) (not exclusive)))))
(assert (invariant r w live))
; acquire-shared
(push 1)
(assert (and live (not w) (= r2 (+ r 1)) (= w2 w) (= live2 live)))
(assert (not (invariant r2 w2 live2)))
(check-sat)
(pop 1)

; release-shared
(push 1)
(assert (and (> r 0) (= r2 (- r 1)) (= w2 w) (= live2 live)))
(assert (not (invariant r2 w2 live2)))
(check-sat)
(pop 1)

; acquire-exclusive
(push 1)
(assert (and live (= r 0) (not w) (= r2 r) w2 (= live2 live)))
(assert (not (invariant r2 w2 live2)))
(check-sat)
(pop 1)

; release-exclusive
(push 1)
(assert (and w (= r2 r) (not w2) (= live2 live)))
(assert (not (invariant r2 w2 live2)))
(check-sat)
(pop 1)

; move-owner
(push 1)
(assert (and live (= r 0) (not w) (= r2 r) (= w2 w) (not live2)))
(assert (not (invariant r2 w2 live2)))
(check-sat)
(pop 1)

; mutant-shared-while-exclusive
(push 1)
(assert (and live (= r2 (+ r 1)) (= w2 w) (= live2 live)))
(assert (not (invariant r2 w2 live2)))
(check-sat)
(pop 1)

; mutant-release-without-loan
(push 1)
(assert (and (= r2 (- r 1)) (= w2 w) (= live2 live)))
(assert (not (invariant r2 w2 live2)))
(check-sat)
(pop 1)

; mutant-move-with-loan
(push 1)
(assert (and live (= r2 r) (= w2 w) (not live2)))
(assert (not (invariant r2 w2 live2)))
(check-sat)
(pop 1)
