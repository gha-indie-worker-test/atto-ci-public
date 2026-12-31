; Token-step refinement for the abstract structural scanner.
; State 0 = outside string, 1 = quoted, 2 = quoted with pending escape.
; Token 0 = quote, 1 = backslash, 2 = opening, 3 = closing delimiter.
; A gap contains zero or more non-structural code points.
(set-logic QF_LIA)
(declare-const state Int)
(declare-const depth Int)
(declare-const gap Int)
(declare-const token Int)
(assert (and (<= 0 state) (<= state 2)))
(assert (and (<= 0 depth) (<= depth 64)))
(assert (>= gap 0))
(assert (and (<= 0 token) (<= token 3)))
; Character reference: an ordinary character consumes a pending escape.
(define-fun before () Int (ite (and (> gap 0) (= state 2)) 1 state))
(define-fun ref-state () Int
  (ite (= before 0) (ite (= token 0) 1 0)
    (ite (= before 2) 1 (ite (= token 0) 0 (ite (= token 1) 2 1)))))
(define-fun ref-depth () Int
  (+ depth (ite (= before 0) (ite (= token 2) 1 (ite (= token 3) (- 1) 0)) 0)))
; Token scanner: ignore a structural token immediately after a backslash.
(define-fun quoted () Bool (distinct state 0))
(define-fun skip () Bool (and (= state 2) (= gap 0)))
(define-fun opt-state () Int
  (ite quoted (ite skip 1 (ite (= token 1) 2 (ite (= token 0) 0 1)))
    (ite (= token 0) 1 0)))
(define-fun opt-depth () Int
  (+ depth (ite quoted 0 (ite (= token 2) 1 (ite (= token 3) (- 1) 0)))))
(define-fun ref-reject () Bool (or (< ref-depth 0) (> ref-depth 64)))
(define-fun opt-reject () Bool (or (< opt-depth 0) (> opt-depth 64)))
; Abstract token transition refinement, including rejection equivalence.
(push) (assert (distinct opt-state ref-state)) (check-sat) (pop)
(push) (assert (distinct opt-depth ref-depth)) (check-sat) (pop)
(push) (assert (xor opt-reject ref-reject)) (check-sat) (pop)
; Accepted steps preserve bounds and valid state.
(push) (assert (not opt-reject))
(assert (or (< opt-depth 0) (> opt-depth 64) (< opt-state 0) (> opt-state 2)))
(check-sat) (pop)
; Negative control: forget the escape when a quote immediately follows it.
(push) (assert skip) (assert (= token 0)) (assert (distinct ref-state 0)) (check-sat) (pop)
; Negative control: count a quoted opening delimiter as structural.
(push) (assert quoted) (assert (= token 2)) (assert (distinct ref-depth (+ depth 1))) (check-sat) (pop)
