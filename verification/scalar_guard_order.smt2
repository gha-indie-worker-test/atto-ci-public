; Abstract source-order semantics of two ordinary scalar return guards and
; an arbitrary structured tail. Condition codes: -1 trap, 0 false, 1 true.
; Outcome status: 0 normal return, 1 trap. Trace bits 1,2,4 record visits.
(set-logic ALL)
(declare-datatype Outcome ((out (status Int) (value Int) (trace Int))))
(declare-const g1 Int)
(declare-const g2 Int)
(declare-const r1 Outcome)
(declare-const r2 Outcome)
(declare-const tail Outcome)
(assert (and (<= (- 1) g1) (<= g1 1) (<= (- 1) g2) (<= g2 1)))
(assert (and (<= 0 (status r1)) (<= (status r1) 1) (= (trace r1) 0)))
(assert (and (<= 0 (status r2)) (<= (status r2) 1) (= (trace r2) 0)))
(assert (and (<= 0 (status tail)) (<= (status tail) 1) (= (trace tail) 4)))
(define-fun prepend ((bit Int) (r Outcome)) Outcome (out (status r) (value r) (+ bit (trace r))))
(define-fun branch ((g Int) (bit Int) (r Outcome) (next Outcome)) Outcome
  (ite (= g (- 1)) (out 1 0 bit) (ite (= g 1) (prepend bit r) (prepend bit next))))
; Source decision table, separately encoded from nested CFG.
(define-fun source () Outcome
  (ite (= g1 (- 1)) (out 1 0 1)
    (ite (= g1 1) (out (status r1) (value r1) 1)
      (ite (= g2 (- 1)) (out 1 0 3)
        (ite (= g2 1) (out (status r2) (value r2) 3)
          (out (status tail) (value tail) 7))))))
(define-fun cfg () Outcome (branch g1 1 r1 (branch g2 2 r2 tail)))
; Six safety obligations: equivalence, first return, trap, second return,
; fall-through, and no tail visit when a preceding guard terminates.
(push) (assert (distinct source cfg)) (check-sat) (pop)
(push) (assert (= g1 1)) (assert (distinct cfg (out (status r1) (value r1) 1))) (check-sat) (pop)
(push) (assert (= g1 (- 1))) (assert (distinct cfg (out 1 0 1))) (check-sat) (pop)
(push) (assert (= g1 0)) (assert (= g2 1)) (assert (distinct cfg (out (status r2) (value r2) 3))) (check-sat) (pop)
(push) (assert (= g1 0)) (assert (= g2 0)) (assert (distinct cfg (out (status tail) (value tail) 7))) (check-sat) (pop)
(push) (assert (or (distinct g1 0) (distinct g2 0))) (assert (>= (trace cfg) 4)) (check-sat) (pop)
; Five mutations must have counterexamples (order, condition trap, dropped
; prefix, inverted test, and eager/unreachable tail evaluation).
(push) (assert (distinct source (branch g2 2 r2 (branch g1 1 r1 tail)))) (check-sat) (pop)
(push) (assert (distinct source (branch (ite (= g1 (- 1)) 0 g1) 1 r1 (branch g2 2 r2 tail)))) (check-sat) (pop)
(push) (assert (distinct source (branch g2 2 r2 tail))) (check-sat) (pop)
(push) (assert (distinct source (branch (ite (= g1 0) 1 (ite (= g1 1) 0 g1)) 1 r1 (branch g2 2 r2 tail)))) (check-sat) (pop)
(push) (assert (distinct g1 0)) (assert (distinct source (prepend 4 cfg))) (check-sat) (pop)
