; Abstract atomic scheduler accounting; not a native implementation proof.
(set-logic QF_LIA)
(declare-const capacity Int)
(declare-const accepted Int)
(declare-const waiting Int)
(declare-const ready Int)
(declare-const running Int)
(declare-const returned Int)
(declare-const closed Bool)
(declare-const action Int)
(assert (> capacity 0))
(assert (and (<= 0 action) (<= action 5)))
; 0 admit, 1 settle, 2 dispatch, 3 finish, 4 stop, 5 idle.
(define-fun inv ((a Int) (w Int) (r Int) (x Int) (d Int) (c Bool)) Bool
 (and (>= a 0) (>= w 0) (>= r 0) (>= x 0) (>= d 0)
      (= a (+ w r x d)) (<= (+ w r x) capacity)
      (=> c (and (= w 0) (= r 0)))))
(define-fun admit () Bool (and (= action 0) (not closed) (< (+ waiting ready running) capacity)))
(define-fun settle () Bool (and (= action 1) (not closed) (> waiting 0)))
(define-fun dispatch () Bool (and (= action 2) (not closed) (> ready 0)))
(define-fun finish () Bool (and (= action 3) (> running 0)))
(define-fun stop () Bool (and (= action 4) (not closed)))
(define-fun an () Int (+ accepted (ite admit 1 0)))
(define-fun wn () Int (ite stop 0 (+ waiting (ite admit 1 0) (ite settle (- 1) 0))))
(define-fun rn () Int (ite stop 0 (+ ready (ite settle 1 0) (ite dispatch (- 1) 0))))
(define-fun xn () Int (+ running (ite dispatch 1 0) (ite finish (- 1) 0)))
(define-fun dn () Int (+ returned (ite finish 1 0) (ite stop (+ waiting ready) 0)))
(define-fun cn () Bool (or closed stop))
; Initial and inductive invariant.
(push) (assert (not (inv 0 0 0 0 0 false))) (check-sat) (pop)
(assert (inv accepted waiting ready running returned closed))
(push) (assert (not (inv an wn rn xn dn cn))) (check-sat) (pop)
; Settlement preserves the total outstanding credit count.
(push) (assert settle) (assert (not (= (+ wn rn xn) (+ waiting ready running)))) (check-sat) (pop)
; Closure does not release running work or admit new work.
(push) (assert stop) (assert (or (not (= xn running)) (not (= an accepted)) (not (= (+ wn rn) 0)))) (check-sat) (pop)
(push) (assert closed) (assert (or (not cn) (> an accepted) (> xn running))) (check-sat) (pop)
; Only finishing running work returns its credit after stop.
(push) (assert closed) (assert (not finish)) (assert (distinct dn returned)) (check-sat) (pop)
; Conditional progress: an available finish decreases the outstanding rank.
(push) (assert closed) (assert (> running 0)) (assert (= action 3)) (assert (not (= xn (- running 1)))) (check-sat) (pop)
; Nonvacuity: stop can retain running work, and final finish can drain it.
(push) (assert stop) (assert (> running 0)) (assert (> waiting 0)) (assert (> xn 0)) (check-sat) (pop)
(push) (assert closed) (assert (= running 1)) (assert finish) (assert (= xn 0)) (check-sat) (pop)
