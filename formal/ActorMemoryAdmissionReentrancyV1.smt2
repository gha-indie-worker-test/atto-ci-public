; Abstract synchronous admission guard and publication; not a proof of JS engine isolation.
(set-logic QF_LIA)
(declare-const busy Bool)
(declare-const request Bool)
(declare-const valid Bool)
(declare-const old-clock Int)
(declare-const new-clock Int)
(define-fun enter () Bool (and request (not busy)))
(define-fun publish () Bool (and enter valid (> new-clock old-clock)))
(define-fun final-clock () Int (ite publish new-clock old-clock))
; An invocation owns the guard only if it successfully entered; a denied nested
; invocation must not clear the outer invocation's guard.
(define-fun busy-during () Bool (or busy enter))
(define-fun busy-after () Bool (and busy (not enter)))
; Nested admission cannot acquire or publish.
(push)(assert busy)(assert request)(assert enter)(check-sat)(pop)
(push)(assert busy)(assert publish)(check-sat)(pop)
; Rejection preserves publication and existing guard ownership.
(push)(assert (not publish))(assert (distinct final-clock old-clock))(check-sat)(pop)
(push)(assert busy)(assert (not busy-after))(check-sat)(pop)
; Entry owns the guard, and normal or exceptional return releases it.
(push)(assert enter)(assert (not busy-during))(check-sat)(pop)
(push)(assert enter)(assert busy-after)(check-sat)(pop)
; A publication strictly increases clock and requires validation.
(push)(assert publish)(assert (<= final-clock old-clock))(check-sat)(pop)
(push)(assert publish)(assert (not valid))(check-sat)(pop)
; Valid entry and malformed-entry rejection are both reachable.
(push)(assert publish)(assert (= old-clock 1))(assert (= new-clock 2))(check-sat)(pop)
(push)(assert enter)(assert (not valid))(assert (not publish))(check-sat)(pop)
; Defective guard allows nested publication; defective unconditional release
; drops an outer guard on nested rejection.
(push)(assert busy)(assert request)(assert valid)(assert (> new-clock old-clock))(check-sat)(pop)
(push)(assert busy)(assert request)(assert (not enter))(assert (distinct busy false))(check-sat)(pop)
