; Arbitrary positive capacity, abstract counts only (not array or memory refinement).
(set-logic QF_LIA)
(declare-const N Int)
(declare-const f Int)
(declare-const r Int)
(declare-const q Int)
(declare-const a Int)
(declare-const e Int)
(define-fun inv ((F Int)(R Int)(Q Int)(A Int)(E Int)) Bool
  (and (> N 0) (>= F 0) (>= R 0) (>= Q 0) (>= A 0) (<= A 1) (>= E 0)
       (= (+ F R Q A E) N)))
; Initialization.
(push)(assert (> N 0))(assert (not (inv N 0 0 0 0)))(check-sat)(pop)
(assert (inv f r q a e))
; Reserve, publish, cancel reusable, cancel exhausted, dispatch, finish reusable, finish exhausted.
(push)(assert (> f 0))(assert (not (inv (- f 1) (+ r 1) q a e)))(check-sat)(pop)
(push)(assert (> r 0))(assert (not (inv f (- r 1) (+ q 1) a e)))(check-sat)(pop)
(push)(assert (> r 0))(assert (not (inv (+ f 1) (- r 1) q a e)))(check-sat)(pop)
(push)(assert (> r 0))(assert (not (inv f (- r 1) q a (+ e 1))))(check-sat)(pop)
(push)(assert (> q 0))(assert (= a 0))(assert (not (inv f r (- q 1) 1 e)))(check-sat)(pop)
(push)(assert (= a 1))(assert (not (inv (+ f 1) r q 0 e)))(check-sat)(pop)
(push)(assert (= a 1))(assert (not (inv f r q 0 (+ e 1))))(check-sat)(pop)
; Full drain includes no reservations, queued items or callback.
(push)(assert (= (+ r q a) 0))(assert (not (and (= (+ f e) N) (= r 0) (= q 0) (= a 0))))(check-sat)(pop)
; No free capacity when all slots exhausted.
(push)(assert (= e N))(assert (not (= f 0)))(check-sat)(pop)
; Mutants: duplicate free push, exhausted slot also returned, missing owner gate, early active drain.
(push)(assert (> r 0))(assert (not (inv (+ f 2) (- r 1) q a e)))(check-sat)(pop)
(push)(assert (= a 1))(assert (not (inv (+ f 1) r q 0 (+ e 1))))(check-sat)(pop)
(push)(assert (> q 0))(assert (= a 1))(assert (not (inv f r (- q 1) (+ a 1) e)))(check-sat)(pop)
(push)(assert (= (+ r q) 0))(assert (= a 1))(check-sat)(pop)
