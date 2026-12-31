; MODEL_ONLY: arbitrary positive capacity, retired slots never recycled.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const f Int)
(declare-const p Int)
(declare-const r Int)
(declare-const c Int)
(declare-const x Int)
(declare-const closed Bool)
(declare-const fn Int)
(declare-const pn Int)
(declare-const rn Int)
(declare-const cn Int)
(declare-const xn Int)
(declare-const cln Bool)
(declare-const op Int)
(declare-const exhausted Bool)
(define-fun inv ((a Int)(b Int)(d Int)(e Int)(g Int)) Bool
  (and (> n 0) (>= a 0) (>= b 0) (>= d 0) (>= e 0) (<= e 1) (>= g 0)
       (= (+ a b d e g) n)))
(define-fun next ((a Int)(b Int)(d Int)(e Int)(g Int)(s Bool)) Bool
  (and (= fn a)(= pn b)(= rn d)(= cn e)(= xn g)(= cln s)))
(define-fun live () Int (+ p r c))
(define-fun liveNext () Int (+ pn rn cn))
(define-fun terminal () Bool (and closed (= live 0)))
(define-fun terminalNext () Bool (and cln (= liveNext 0)))
; Completion allowed after graceful seal; exactly one running owner.
; Cancel and finish either restore one free credit or retire it permanently.
(define-fun step () Bool (or
  (and (= op 0) (not closed) (> f 0) (next (- f 1) (+ p 1) r c x closed))
  (and (= op 1) (> p 0) (next f (- p 1) (+ r 1) c x closed))
  (and (= op 2) (> r 0) (= c 0) (next f p (- r 1) 1 x closed))
  (and (= op 3) (> p 0) (next (+ f (ite exhausted 0 1)) (- p 1) r c (+ x (ite exhausted 1 0)) closed))
  (and (= op 4) (= c 1) (next (+ f (ite exhausted 0 1)) p r 0 (+ x (ite exhausted 1 0)) closed))
  (and (= op 5) (next f p r c x true))
  (and (= op 6) (next f p r c x closed))))
; 1 initial validity, including all slots already exhausted.
(push) (assert (> n 0)) (assert (>= x 0)) (assert (<= x n)) (assert (not (inv (- n x) 0 0 0 x))) (check-sat) (pop)
(assert (inv f p r c x))
; 2 preservation of capacity and owner exclusion.
(push) (assert step) (assert (not (inv fn pn rn cn xn))) (check-sat) (pop)
; 3 closure monotonic and no subsequent admission.
(push) (assert step) (assert closed) (assert (or (not cln) (= op 0))) (check-sat) (pop)
; 4 retired slots never return to circulation.
(push) (assert step) (assert (< xn x)) (check-sat) (pop)
; 5 terminal observation is stable.
(push) (assert step) (assert terminal) (assert (not terminalNext)) (check-sat) (pop)
; 6 post-close live credits never increase.
(push) (assert step) (assert closed) (assert (> liveNext live)) (check-sat) (pop)
; 7 publish and claim transfer, not release, live debt.
(push) (assert step) (assert (or (= op 1) (= op 2))) (assert (distinct liveNext live)) (check-sat) (pop)
; 8 successful cancel or finish consumes exactly one debt.
(push) (assert step) (assert (or (= op 3) (= op 4))) (assert (distinct liveNext (- live 1))) (check-sat) (pop)
; Nonvacuity: publication after seal, claim after seal, terminal with retired slots.
(push) (assert step) (assert closed) (assert (= op 1)) (check-sat) (pop)
(push) (assert step) (assert closed) (assert (= op 2)) (check-sat) (pop)
(push) (assert terminal) (assert (> x 0)) (check-sat) (pop)
; Mutation witnesses: double refund, reuse retired slot, ignore active callback.
(push) (assert (> p 0)) (assert (next (+ f 2) (- p 1) r c x closed)) (assert (not (inv fn pn rn cn xn))) (check-sat) (pop)
(push) (assert (> x 0)) (assert (next (+ f 1) p r c (- x 1) closed)) (assert (< xn x)) (check-sat) (pop)
(push) (assert closed) (assert (= p 0)) (assert (= r 0)) (assert (= c 1)) (assert (not terminal)) (check-sat) (pop)
