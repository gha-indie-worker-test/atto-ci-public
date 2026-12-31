; Closed mailbox abstract transition ranking, capacity excludes active turn.
; No unconditional liveness or scheduler/timing guarantee.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const q Int)
(declare-const a Int)
(declare-const event Int)
(assert (> cap 0))
(assert (and (<= 0 q) (<= q cap) (<= 0 a) (<= a 1)))
; Dispatch, commit, panic, or stutter/denied operation.
(assert (and (<= 0 event) (<= event 3)))
(define-fun dispatch () Bool (and (= event 0) (= a 0) (> q 0)))
(define-fun commit () Bool (and (= event 1) (= a 1)))
(define-fun panic () Bool (and (= event 2) (= a 1)))
(define-fun q2 () Int (ite panic 0 (ite dispatch (- q 1) q)))
(define-fun a2 () Int (ite dispatch 1 (ite (or commit panic) 0 a)))
(define-fun rank () Int (+ (* 2 q) a))
(define-fun rank2 () Int (+ (* 2 q2) a2))
; Nonnegative bounded rank initially.
(push) (assert (or (< rank 0) (> rank (+ (* 2 cap) 1)))) (check-sat) (pop)
; State bounds preserved.
(push) (assert (or (< q2 0) (> q2 cap) (< a2 0) (> a2 1))) (check-sat) (pop)
; Zero iff drained.
(push) (assert (distinct (= rank 0) (and (= q 0) (= a 0)))) (check-sat) (pop)
; Every productive transition strictly decreases rank.
(push) (assert (or dispatch commit panic)) (assert (>= rank2 rank)) (check-sat) (pop)
; No permitted operation can increase rank.
(push) (assert (> rank2 rank)) (check-sat) (pop)
; Nonempty state has an enabled productive action (dispatch or commit).
(push) (assert (> rank 0)) (assert (not (or (and (= a 0) (> q 0)) (= a 1)))) (check-sat) (pop)
; Drained is absorbing.
(push) (assert (= rank 0)) (assert (distinct rank2 0)) (check-sat) (pop)
; Negative: stuttering permits nontermination without progress assumption.
(push) (assert (> rank 0)) (assert (= event 3)) (assert (= rank2 rank)) (check-sat) (pop)
; Negative: admission after close would increase rank.
(push) (assert (< q cap)) (assert (> (+ (* 2 (+ q 1)) a) rank)) (check-sat) (pop)
