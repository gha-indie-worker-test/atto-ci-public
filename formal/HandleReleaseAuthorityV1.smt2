; One actor-local allocation location and one generation-checked slot.
; Serialized transitions; trusted owner/slot association, no physical concurrency proof.
(set-logic QF_LIA)
(declare-const owner Int) ; 0 free, 1 raw-owned, 2 handle-owned
(declare-const live Bool)
(declare-const retired Bool)
(declare-const gen Int)
(declare-const max_gen Int)
(declare-const request_gen Int)
(declare-const op Int) ; 0 noop, 1 raw alloc, 2 handle alloc, 3 raw free, 4 handle free
(define-fun inv ((o Int) (l Bool) (r Bool) (g Int)) Bool
  (and (<= 0 o) (<= o 2) (= l (= o 2)) (=> r (not l)) (<= 1 g) (<= g max_gen)))
(assert (> max_gen 1))
(assert (inv owner live retired gen))
(assert (and (<= 0 op) (<= op 4)))
(define-fun ra () Bool (and (= op 1) (= owner 0)))
(define-fun ha () Bool (and (= op 2) (= owner 0) (not live) (not retired)))
(define-fun rf () Bool (and (= op 3) (= owner 1)))
(define-fun hf () Bool (and (= op 4) (= owner 2) live (not retired) (= request_gen gen)))
(define-fun admitted () Bool (or ra ha rf hf))
(define-fun next_owner () Int (ite ra 1 (ite ha 2 (ite (or rf hf) 0 owner))))
(define-fun next_live () Bool (ite ha true (ite hf false live)))
(define-fun next_retired () Bool (or retired (and hf (= gen max_gen))))
(define-fun next_gen () Int (ite (and hf (< gen max_gen)) (+ gen 1) gen))
; Inductive ownership and generation invariant for all modeled transitions.
(push)(assert (not (inv next_owner next_live next_retired next_gen)))(check-sat)(pop)
; A denied transition is completely atomic in the modeled state.
(push)(assert (not admitted))(assert (or (distinct next_owner owner) (distinct next_live live) (distinct next_retired retired) (distinct next_gen gen)))(check-sat)(pop)
; Raw release of handle-owned object is denied and leaves handle live.
(push)(assert (= op 3))(assert live)(assert (or admitted (not next_live) (distinct next_owner 2)))(check-sat)(pop)
; Stale generation cannot authorize release.
(push)(assert (= op 4))(assert (distinct request_gen gen))(assert admitted)(check-sat)(pop)
; Proper handle release invalidates old slot and advances or retires generation.
(push)(assert hf)(assert (or next_live (and (not next_retired) (<= next_gen gen))))(check-sat)(pop)
; Generation cannot regress, including at maximum.
(push)(assert (< next_gen gen))(check-sat)(pop)
; Retired slot cannot be reissued.
(push)(assert retired)(assert ha)(check-sat)(pop)
; A raw-owned object cannot be released by handle route.
(push)(assert (= owner 1))(assert (= op 4))(assert admitted)(check-sat)(pop)
; Reachability controls: valid raw and handle release and retirement.
(push)(assert rf)(check-sat)(pop)
(push)(assert hf)(assert (< gen max_gen))(assert (= next_gen (+ gen 1)))(check-sat)(pop)
(push)(assert hf)(assert (= gen max_gen))(assert next_retired)(check-sat)(pop)
; Mutant 1: raw free bypasses release ownership, leaves slot live and location free.
(push)(assert (= op 3))(assert (= owner 2))(assert (not (inv 0 live retired gen)))(check-sat)(pop)
; Mutant 2: wrong-generation handle accepted if generation comparison removed.
(push)(assert (= op 4))(assert (= owner 2))(assert (distinct request_gen gen))(assert (not retired))(check-sat)(pop)
; Mutant 3: wrap max generation to one instead of retiring the slot.
(push)(assert hf)(assert (= gen max_gen))(assert (< 1 gen))(check-sat)(pop)
