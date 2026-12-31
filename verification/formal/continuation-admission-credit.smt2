; Abstract capacity accounting: not C++ refinement or allocator proof.
(set-logic QF_LIA)
(declare-const cap Int)
(declare-const pending Int)
(declare-const running Int)
(declare-const free Int)
(declare-const identity Int)
(declare-const closed Bool)
(declare-const current Bool)
(assert (and (> cap 0) (>= pending 0) (>= running 0)
             (<= (+ pending running) cap) (= free (- cap pending))))
(assert (and (>= identity 1) (<= identity 18446744073709551615)))
(define-fun admitted () Bool
  (and (not closed) current (< running free) (< identity 18446744073709551615)))
(define-fun pending-next () Int (ite admitted (+ pending 1) pending))
(define-fun free-next () Int (ite admitted (- free 1) free))
(define-fun identity-next () Int (ite admitted (+ identity 1) identity))
; Equivalent capacity predicates under the invariant.
(push) (assert (xor (>= running free) (>= (+ pending running) cap))) (check-sat) (pop)
; An admitted reservation preserves resource conservation.
(push) (assert (or (> (+ pending-next running) cap) (< free-next 0)
                   (not (= (+ pending-next free-next) cap)))) (check-sat) (pop)
; An admitted reservation has a free physical ticket index.
(push) (assert admitted) (assert (<= free 0)) (check-sat) (pop)
; Rejected reservations do not consume credit or identity.
(push) (assert (not admitted))
(assert (or (not (= pending-next pending)) (not (= free-next free))
            (not (= identity-next identity)))) (check-sat) (pop)
; The bounded identity counter does not overflow.
(push) (assert (> identity-next 18446744073709551615)) (check-sat) (pop)
; A closed or stale actor cannot admit a reservation.
(push) (assert (or closed (not current))) (assert admitted) (check-sat) (pop)
; Nonvacuity: capacity permits a reservation.
(push) (assert (= cap 2)) (assert (= pending 0)) (assert (= running 1))
(assert admitted) (check-sat) (pop)
; Nonvacuity: a retained execution can exhaust capacity.
(push) (assert (= cap 1)) (assert (= pending 0)) (assert (= running 1))
(assert (not closed)) (assert current) (assert (not admitted)) (check-sat) (pop)
; Nonvacuity: identity exhaustion with available capacity is denied.
(push) (assert (= cap 1)) (assert (= pending 0)) (assert (= running 0))
(assert (= identity 18446744073709551615)) (assert (not closed)) (assert current)
(assert (not admitted)) (check-sat) (pop)
