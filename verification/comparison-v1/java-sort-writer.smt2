(set-logic QF_LIA)
(declare-const state Int)
(declare-const n Int)
(declare-const p Int)
(declare-const j Int)
(declare-const valid Int)
(define-fun admitted () Bool (= state 0))
(define-fun after-acquire () Int (ite admitted (- 1) state))
(define-fun checked () Bool (and (<= 0 n 16) (= valid n)))
(define-fun writes () Bool (and admitted checked (<= 1 p) (< p n) (<= 0 j) (< j (- n p))))
; CAS succeeds only from idle; active readers and writers deny admission.
(push)(assert (or (> state 0) (= state (- 1))))(assert admitted)(check-sat)(pop)
; Failure leaves the prior writer/reader state unchanged.
(push)(assert (not admitted))(assert (distinct after-acquire state))(check-sat)(pop)
; The bounded adjacent slots are both in the validated range.
(push)(assert writes)(assert (or (< j 0) (>= (+ j 1) n)))(check-sat)(pop)
; No swap is admitted for incomplete validation or an oversized array.
(push)(assert writes)(assert (or (< valid n) (> n 16)))(check-sat)(pop)
; In the admitted writer path, a second writer cannot acquire until release.
(push)(assert admitted)(assert (= after-acquire 0))(check-sat)(pop)
; Mutant: treating nonnegative reader counts as idle admits a writer.
(push)(assert (> state 0))(assert (>= state 0))(check-sat)(pop)
; Mutant: validating only the first pair admits a partially validated array.
(push)(assert (= state 0))(assert (<= 3 n 16))(assert (= valid 2))(assert (<= 2 valid))(assert (< valid n))(check-sat)(pop)
