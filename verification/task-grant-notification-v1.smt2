; Atomic producer / snapshot abstraction. One reactor, two possible obligations.
; p denotes pending eligibility, h retained scheduler hint, s sticky notification.
(set-logic QF_UF)
(declare-const p Bool)(declare-const h Bool)(declare-const s Bool)
(declare-const publish Bool)(declare-const snapshot Bool)(declare-const consume Bool)(declare-const cancel Bool)
(assert (or (not publish) (and (not snapshot) (not consume) (not cancel))))
(assert (or (not snapshot) (and (not consume) (not cancel))))
(assert (or (not consume) (not cancel)))
; snapshot cannot discard an unconsumed hint; consumer either resumes or revalidates.
(define-fun inv ((p Bool)(h Bool)(s Bool)) Bool (=> p (or h s)))
(assert (inv p h s))
; publication creates eligibility and a sticky bit. cancellation removes eligibility.
; consume only removes pending if a grant was actually accepted.
(define-fun accepted () Bool (and consume p h))
(define-fun p2 () Bool (ite publish true (ite (or cancel accepted) false p)))
(define-fun h2 () Bool (ite snapshot p (ite consume false h)))
(define-fun s2 () Bool (ite publish true (ite snapshot false s)))
(push)(assert (not (inv p2 h2 s2)))(check-sat)(pop)
(push)(assert publish)(assert (not s2))(check-sat)(pop)
(push)(assert snapshot)(assert p)(assert (not h2))(check-sat)(pop)
(push)(assert accepted)(assert (not p))(check-sat)(pop)
(push)(assert cancel)(assert p2)(check-sat)(pop)
(push)(assert (not publish))(assert (not snapshot))(assert s)(assert (not s2))(check-sat)(pop)
; controls: publish with no notification; snapshot clearing without retaining hint;
; stale hint may exist after cancel; coalesced already-set signal.
(push)(assert (not p))(assert (not h))(assert (not s))(assert publish)(check-sat)(pop)
(push)(assert p)(assert s)(assert (not h))(assert snapshot)(check-sat)(pop)
(push)(assert p)(assert h)(assert cancel)(assert h2)(assert (not p2))(check-sat)(pop)
(push)(assert s)(assert publish)(assert s2)(check-sat)(pop)
