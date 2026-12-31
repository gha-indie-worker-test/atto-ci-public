; Serialized competing promotions with one free slot, followed by STOP.
; No memory ordering or implementation refinement claim.
(set-logic QF_BV)
(declare-const open Bool)
(declare-const a Bool)
(declare-const b Bool)
(declare-const a_first Bool)
(declare-const stop_first Bool)
(define-fun admitted-open () Bool (and open (not stop_first)))
(define-fun first-present () Bool (ite a_first a b))
(define-fun second-present () Bool (ite a_first b a))
(define-fun first-wins () Bool (and admitted-open first-present))
(define-fun second-wins () Bool (and admitted-open second-present (not first-wins)))
(define-fun a-wins () Bool (ite a_first first-wins second-wins))
(define-fun b-wins () Bool (ite a_first second-wins first-wins))
(define-fun a-after () Bool (and a (not a-wins)))
(define-fun b-after () Bool (and b (not b-wins)))
; O1: at most one source consumed.
(push)(assert a-wins)(assert b-wins)(check-sat)(pop)
; O2: losing source preserved.
(push)(assert (or (and a (not a-wins) (not a-after)) (and b (not b-wins) (not b-after))))(check-sat)(pop)
; O3: STOP-first never admits.
(push)(assert stop_first)(assert (or a-wins b-wins))(check-sat)(pop)
; O4: when open and present, exactly one wins.
(push)(assert admitted-open)(assert (or a b))(assert (not (xor a-wins b-wins)))(check-sat)(pop)
; C1: either ordering can win.
(push)(assert a)(assert b)(assert a-wins)(check-sat)(pop)
; C2
(push)(assert a)(assert b)(assert b-wins)(check-sat)(pop)
; C3: STOP can deny both intact.
(push)(assert a)(assert b)(assert stop_first)(assert a-after)(assert b-after)(check-sat)(pop)
