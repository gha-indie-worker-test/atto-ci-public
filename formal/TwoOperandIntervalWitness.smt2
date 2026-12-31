; Constructive sufficiency for closed signed-i32 interval comparison feasibility.
; Companion to TwoOperandInterval.smt2 (necessity). Mathematical reference only.
(set-logic QF_LIA)
(set-option :timeout 5000)
(declare-const al Int)
(declare-const ah Int)
(declare-const bl Int)
(declare-const bh Int)
(assert (and (<= (- 2147483648) al ah 2147483647)
             (<= (- 2147483648) bl bh 2147483647)))
(define-fun inside ((a Int) (b Int)) Bool
  (and (<= al a ah) (<= bl b bh)))
(define-fun common () Int (ite (>= al bl) al bl))
(define-fun nx () Int (ite (distinct al bh) al ah))
(define-fun ny () Int (ite (distinct al bh) bh bl))
; Each feasible relation has an explicit in-range satisfying pair.
(push) (assert (and (< al bh) (not (and (inside al bh) (< al bh))))) (check-sat) (pop)
(push) (assert (and (<= al bh) (not (and (inside al bh) (<= al bh))))) (check-sat) (pop)
(push) (assert (and (> ah bl) (not (and (inside ah bl) (> ah bl))))) (check-sat) (pop)
(push) (assert (and (>= ah bl) (not (and (inside ah bl) (>= ah bl))))) (check-sat) (pop)
(push) (assert (and (<= al bh) (<= bl ah)
  (not (and (inside common common) (= common common))))) (check-sat) (pop)
(push) (assert (and (not (and (= al ah) (= bl bh) (= al bl)))
  (not (and (inside nx ny) (distinct nx ny))))) (check-sat) (pop)
; Negative controls: incorrect endpoint or overlap witness must be refutable.
(push) (assert (and (< al bh) (not (< ah bl)))) (check-sat) (pop)
(push) (assert (and (<= al bh) (<= bl ah) (not (inside al al)))) (check-sat) (pop)
(push) (assert (and (not (and (= al ah) (= bl bh) (= al bl))) (= al bl))) (check-sat) (pop)
; Nonvacuity at signed width extremes and a singleton equality.
(push) (assert (and (= al (- 2147483648)) (= bh 2147483647) (inside al bh) (< al bh))) (check-sat) (pop)
(push) (assert (and (= al ah bl bh 2147483647) (inside common common))) (check-sat) (pop)
