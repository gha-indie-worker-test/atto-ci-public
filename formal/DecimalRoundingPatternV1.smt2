; Abstract exact magnitude rounding. q >= 0, d > 0, 0 <= r < d.
; Modes: 0 half-even, 1 half-up, 2 half-down, 3 up, 4 down,
; 5 ceiling, 6 floor, 7 unnecessary; any other code is invalid.
; Outcome: 0 retain, 1 increment, 2 throw, 3 raise.
(set-logic QF_LIA)
(declare-const q Int)
(declare-const r Int)
(declare-const d Int)
(declare-const m Int)
(declare-const neg Bool)
(assert (and (>= q 0) (> d 0) (>= r 0) (< r d)))
(define-fun half ((tie Bool)) Bool (or (> (* 2 r) d) (and (= (* 2 r) d) tie)))
(define-fun valid () Bool (and (<= 0 m) (<= m 7)))
(define-fun choice () Int
  (ite (= r 0) 0
    (ite (= m 7) 2
      (ite (not valid) 3
        (ite (or (= m 3) (and (= m 5) (not neg)) (and (= m 6) neg)
                 (and (= m 0) (half (= (mod q 2) 1)))
                 (and (= m 1) (half true)) (and (= m 2) (half false))) 1 0)))))
(define-fun nearest () Int
  (ite (< r (- d r)) 0 (ite (> r (- d r)) 1
    (ite (= m 1) 1 (ite (= m 2) 0 (mod q 2))))))
(define-fun oracle () Int
  (ite (= r 0) 0
    (ite (not valid) 3 (ite (= m 7) 2
      (ite (= m 3) 1 (ite (= m 4) 0
        (ite (= m 5) (ite neg 0 1) (ite (= m 6) (ite neg 1 0) nearest))))))))
(push)
(assert (not (= choice oracle)))
(check-sat)
(pop)
(push)
(assert (and valid (= r 0) (not (= choice 0))))
(check-sat)
(pop)
(push)
(assert (and (> r 0) (= m 7) (not (= choice 2))))
(check-sat)
(pop)
(push)
(assert (and (> r 0) (not valid) (not (= choice 3))))
(check-sat)
(pop)
(push)
(assert (and (> r 0) (= m 0) (= (* 2 r) d) (not (= (mod (+ q choice) 2) 0))))
(check-sat)
(pop)
(push)
(assert (and (> r 0) (= m 5) (not (= choice (ite neg 0 1)))))
(check-sat)
(pop)
(push)
(assert (and (> r 0) (= m 6) (not (= choice (ite neg 1 0)))))
(check-sat)
(pop)
; Negative controls: wrong ties, wrong directed rounding, silent invalid mode.
(push)
(assert (and (= m 0) (> r 0) (= (* 2 r) d) (= (mod q 2) 0) (not (= choice 1))))
(check-sat)
(pop)
(push)
(assert (and (= m 5) (> r 0) neg (not (= choice 1))))
(check-sat)
(pop)
(push)
(assert (and (not valid) (> r 0) (not (= choice 0))))
(check-sat)
(pop)
