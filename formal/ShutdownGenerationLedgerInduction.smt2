; Two-slot shutdown ledger, arbitrary uint64 generation, serialized atomic transitions.
; No implementation-refinement or memory-model claim.
(set-logic QF_LIA)
(define-fun max () Int 18446744073709551615)
(declare-const g Int)
(declare-const a Int)
(declare-const b Int)
(declare-const seen Bool)
(declare-const eg Int)
(declare-const op Int)
(declare-const i Int)
(declare-const value Int)
(define-fun terminal ((x Int)) Bool (<= 0 x 2))
(define-fun inv ((e Int)(x Int)(y Int)(s Bool)) Bool
  (and (<= 0 e max) (<= -1 x 2) (<= -1 y 2) (=> s (and (terminal x) (terminal y)))))
(assert (inv g a b seen))
(define-fun publish () Bool (and (= op 0) (= eg g) (terminal value)
  (or (and (= i 0) (= a (- 1))) (and (= i 1) (= b (- 1))))))
(define-fun observe () Bool (and (= op 1) (= eg g) (not seen) (terminal a) (terminal b)))
(define-fun restart () Bool (and (= op 2) (= eg g) seen (< g max)))
(define-fun accepted () Bool (or publish observe restart))
(define-fun g2 () Int (ite restart (+ g 1) g))
(define-fun a2 () Int (ite restart (- 1) (ite (and publish (= i 0)) value a)))
(define-fun b2 () Int (ite restart (- 1) (ite (and publish (= i 1)) value b)))
(define-fun s2 () Bool (and (not restart) (or seen observe)))
(define-fun stutter () Bool (and (= g g2) (= a a2) (= b b2) (= seen s2)))
; inductive invariant
(push)(assert (not (inv g2 a2 b2 s2)))(check-sat)(pop)
; mismatched generation does not change the state
(push)(assert (distinct eg g))(assert (not stutter))(check-sat)(pop)
; all rejected transitions stutter
(push)(assert (not accepted))(assert (not stutter))(check-sat)(pop)
; no observation before both outcomes are terminal
(push)(assert observe)(assert (or (= a (- 1)) (= b (- 1))))(check-sat)(pop)
; repeated observation is denied
(push)(assert seen)(assert observe)(check-sat)(pop)
; terminal slot cannot be overwritten by publication
(push)(assert (= op 0))(assert (or (and (= i 0)(terminal a)) (and (= i 1)(terminal b))))(assert publish)(check-sat)(pop)
; successful publication only changes its selected slot
(push)(assert publish)(assert (or (distinct g2 g)(distinct s2 seen)(and (= i 0)(or (distinct a2 value)(distinct b2 b)))(and (= i 1)(or (distinct b2 value)(distinct a2 a)))))(check-sat)(pop)
; restart is impossible before observation
(push)(assert restart)(assert (not seen))(check-sat)(pop)
; restart at exhausted generation is denied
(push)(assert (= g max))(assert restart)(check-sat)(pop)
; restart strictly advances and clears all outcomes
(push)(assert restart)(assert (or (<= g2 g)(distinct a2 (- 1))(distinct b2 (- 1))s2))(check-sat)(pop)
; invariant-state satisfiability controls
(push)(assert publish)(assert (= i 0))(check-sat)(pop)
(push)(assert publish)(assert (= i 1))(check-sat)(pop)
(push)(assert observe)(check-sat)(pop)
(push)(assert restart)(check-sat)(pop)
(push)(assert (= op 0))(assert (< eg g))(assert stutter)(check-sat)(pop)
(push)(assert (= op 2))(assert (= g max))(assert seen)(assert (= eg g))(assert stutter)(check-sat)(pop)
