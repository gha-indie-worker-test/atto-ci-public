; Abstract cleanup progress, arbitrary finite queued callbacks.
; Each callback has at most three parks; scheduler/operation progress assumed.
; Cancellation may stutter, and no bound on wall time or fairness is claimed.
(set-logic QF_LIA)
(declare-const q Int)
(declare-const b Int)
(declare-const p Int)
(declare-const q2 Int)
(declare-const b2 Int)
(declare-const p2 Int)
; 0 drain, 1 running, 2 pending, 3 ready, 4 published, 5 retired
(define-fun valid ((n Int) (k Int) (phase Int)) Bool
 (and (<= 0 n) (<= 0 phase) (<= phase 5)
      (<= 0 k) (<= k 3)
      (=> (or (= phase 0) (>= phase 4)) (= k 0))
      (=> (>= phase 4) (= n 0))))
(define-fun rank ((n Int) (k Int) (phase Int)) Int
 (+ (* 14 n) (ite (= phase 0) 2
              (ite (= phase 1) (+ (* 3 k) 3)
              (ite (= phase 2) (+ (* 3 k) 5)
              (ite (= phase 3) (+ (* 3 k) 4)
              (ite (= phase 4) 1 0)))))))
(assert (valid q b p))
(define-fun start () Bool (and (= p 0) (> q 0) (= p2 1) (= q2 (- q 1)) (= b2 3)))
(define-fun park () Bool (and (= p 1) (> b 0) (= p2 2) (= q2 q) (= b2 (- b 1))))
(define-fun complete () Bool (and (= p 2) (= p2 3) (= q2 q) (= b2 b)))
(define-fun resume () Bool (and (= p 3) (= p2 1) (= q2 q) (= b2 b)))
(define-fun finish () Bool (and (= p 1) (= p2 0) (= q2 q) (= b2 0)))
(define-fun publish () Bool (and (= p 0) (= q 0) (= p2 4) (= q2 0) (= b2 0)))
(define-fun retire () Bool (and (= p 4) (= p2 5) (= q2 0) (= b2 0)))
(define-fun progress () Bool (or start park complete resume finish publish retire))
; Natural rank and zero exactly at retirement.
(push)(assert (< (rank q b p) 0))(check-sat)(pop)
(push)(assert (distinct (= (rank q b p) 0) (= p 5)))(check-sat)(pop)
; Every admitted progress transition preserves validity and strictly decreases rank.
(push)(assert progress)(assert (not (valid q2 b2 p2)))(check-sat)(pop)
(push)(assert progress)(assert (>= (rank q2 b2 p2) (rank q b p)))(check-sat)(pop)
; A nonretired valid state has at least one syntactically enabled progress action.
; Pending completion is a conditional environment action, not a fairness guarantee.
(push)(assert (< p 5))(assert (not (or (and (= p 0) (> q 0))
 (= p 1) (= p 2) (= p 3) (and (= p 0) (= q 0)) (= p 4))))(check-sat)(pop)
; Negative control: parking without spending the finite budget can increase rank.
(push)(assert (= p 1))(assert (> b 0))(assert (= p2 2))(assert (= q2 q))(assert (= b2 b))
 (assert (valid q2 b2 p2))(assert (>= (rank q2 b2 p2) (rank q b p)))(check-sat)(pop)
; Negative control: without scheduler fairness, ready may stutter forever.
(push)(assert (= p 3))(assert (= p2 p))(assert (= q2 q))(assert (= b2 b))
 (assert (= (rank q2 b2 p2) (rank q b p)))(check-sat)(pop)
