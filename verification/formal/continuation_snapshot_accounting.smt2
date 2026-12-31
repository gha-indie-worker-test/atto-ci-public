; MODEL_ONLY: coherent snapshot read under one lock; not an implementation proof.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const p Int)
(declare-const e Int)
(declare-const closed Bool)
(assert (and (> cap 0) (>= p 0) (>= e 0) (<= (+ p e) cap)
             (=> closed (= p 0))))
(define-fun free_slots () Int (- cap p))
(define-fun available () Int (- free_slots e))
(define-fun ready () Bool (and closed (= p 0) (= e 0)))
; Coherent read preserves all constraints and cannot underflow subtraction.
(push)(assert (< available 0))(check-sat)(pop)
(push)(assert (> available cap))(check-sat)(pop)
(push)(assert (distinct (+ p e available) cap))(check-sat)(pop)
(push)(assert (and ready (or (not closed) (> p 0) (> e 0))))(check-sat)(pop)
(push)(assert (and closed (> e 0) ready))(check-sat)(pop)
(push)(assert (and closed (= e 0) (not ready)))(check-sat)(pop)
; Nonvacuity: full capacity while closing and final retirement.
(push)(assert (and closed (= e cap) (= available 0) (not ready)))(check-sat)(pop)
(push)(assert (and closed (= e 0) ready (= available cap)))(check-sat)(pop)
; A torn read across one claim converts P -> E. Old P + new E may exceed cap.
(push)(assert (> p 0))(assert (= (+ p e) cap))
(assert (> (+ p (+ e 1)) cap))(check-sat)(pop)
; A torn read across one release can report an apparent missing credit.
(push)(assert (> e 0))(assert (distinct (+ p (- e 1) available) cap))(check-sat)(pop)
