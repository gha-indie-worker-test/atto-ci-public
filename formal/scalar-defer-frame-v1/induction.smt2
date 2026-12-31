; Inductive serialized scalar cleanup frame, arbitrary finite capture count.
; Model uses mathematical integers; actual emitter has 1..8 aligned i64 cells.
; A returning trusted callback has an ordinary integer status, zero = success.
; No panic, suspension, longjmp, reentrant frame mutation or host allocation proof.
(set-logic QF_AUFLIA)
(declare-const n Int)
(declare-const top Int)
(declare-const first Int)
(declare-const result Int)
(declare-const statuses (Array Int Int))
(declare-const live (Array Int Bool))
(declare-const cells (Array Int Int))
(declare-const j Int)
(declare-const ret Int)
(declare-const out Int)
(assert (and (> n 0) (<= 0 top) (<= top n)))
(define-fun step () Bool (> top 0))
(define-fun idx () Int (- top 1))
(define-fun rc () Int (select statuses idx))
(define-fun top2 () Int (ite step idx top))
(define-fun first2 () Int (ite (and step (= first n) (distinct rc 0)) idx first))
(define-fun result2 () Int (ite (and step (= first n) (distinct rc 0)) rc result))
(define-fun live2 () (Array Int Bool) (ite step (store live idx false) live))
(define-fun cells2 () (Array Int Int) (ite step (store cells idx 0) cells))
; first=n is the sentinel for no failure. Otherwise first is the greatest
; failed ordinal already visited (the earliest in reverse registration order).
(assert (or (= first n) (and (<= top first) (< first n))))
(assert (= (= first n) (= result 0)))
(assert (=> (< first n) (= result (select statuses first))))
; Pointwise invariant, with arbitrary witness j in the registered domain.
(define-fun domain () Bool (and (<= 0 j) (< j n)))
(assert (=> domain (= (select live j) (< j top))))
(assert (=> (and domain (>= j top)) (= (select cells j) 0)))
(assert (=> (and domain (>= j top) (> j first)) (= (select statuses j) 0)))
; Sentinel case: every visited status is zero.
(assert (=> (and domain (>= j top) (= first n)) (= (select statuses j) 0)))
; Base: all registrations live, no visit, no pending failure.
(push)(assert (= top n))(assert (not (and (= first n) (= result 0))))(check-sat)(pop)
; LIFO index is in bounds and live (instantiate pointwise witness).
(push)(assert step)(assert (= j idx))(assert (not (and domain (select live j))))(check-sat)(pop)
; Progress rank strictly decreases with each returning callback.
(push)(assert step)(assert (not (and (<= 0 top2) (< top2 top))))(check-sat)(pop)
; Live prefix maintained at arbitrary witness.
(push)(assert domain)(assert (distinct (select live2 j) (< j top2)))(check-sat)(pop)
; Retired cells cleared at arbitrary witness.
(push)(assert domain)(assert (>= j top2))(assert (distinct (select cells2 j) 0))(check-sat)(pop)
; Failure witness maintained, exact status and index.
(push)(assert (not (or (= first2 n) (and (<= top2 first2) (< first2 n)))))(check-sat)(pop)
(push)(assert (distinct (= first2 n) (= result2 0)))(check-sat)(pop)
(push)(assert (< first2 n))(assert (distinct result2 (select statuses first2)))(check-sat)(pop)
; Higher visited ordinal cannot have failed (first-error priority).
(push)(assert domain)(assert (>= j top2))(assert (> j first2))(assert (distinct (select statuses j) 0))(check-sat)(pop)
(push)(assert domain)(assert (>= j top2))(assert (= first2 n))(assert (distinct (select statuses j) 0))(check-sat)(pop)
; No repeated retirement once drained; no mutation after empty.
(push)(assert (= top 0))(assert (or (distinct top2 top) (distinct first2 first) (distinct result2 result) (distinct live2 live) (distinct cells2 cells)))(check-sat)(pop)
; Return is published only after drain and no ordinary error.
(define-fun published () Bool (and (= top2 0) (= result2 0)))
(define-fun out2 () Int (ite published ret out))
(push)(assert (not published))(assert (distinct out2 out))(check-sat)(pop)
(push)(assert published)(assert (or (distinct top2 0) (distinct result2 0) (distinct out2 ret)))(check-sat)(pop)
; Mutations must be reachable: overwrite first failure, clear wrong slot,
; fail to spend rank, or publish pending return on failure.
(push)(assert step)(assert (< first n))(assert (distinct rc 0))(assert (distinct rc result))(check-sat)(pop)
(push)(assert step)(assert (= j idx))(assert (select live j))(assert (distinct (select cells j) 0))(check-sat)(pop)
(push)(assert step)(assert (not (< top top)))(check-sat)(pop)
(push)(assert (= top2 0))(assert (distinct result2 0))(assert (distinct ret out))(check-sat)(pop)
