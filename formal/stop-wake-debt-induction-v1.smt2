; MODEL_ONLY: aggregate overapproximation, arbitrary integer capacity.
; Does not establish per-ticket identity, concrete memory ordering or fairness.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const p Int)
(declare-const r Int)
(declare-const c Int)
(declare-const e Int)
(declare-const stopped Bool)
(declare-const pn Int)
(declare-const rn Int)
(declare-const cn Int)
(declare-const en Int)
(declare-const sn Bool)
(declare-const op Int)
(define-fun inv ((a Int) (b Int) (d Int) (x Int) (s Bool)) Bool
  (and (> n 0) (>= a 0) (>= b 0) (>= d 0) (>= x a)
       (<= (+ a b d) n) (<= x n) (=> s (and (= a 0) (= b 0)))))
(define-fun state ((a Int) (b Int) (d Int) (x Int) (s Bool)) Bool
  (and (= pn a) (= rn b) (= cn d) (= en x) (= sn s)))
(define-fun oldDebt () Int (+ p r c e))
(define-fun newDebt () Int (+ pn rn cn en))
(define-fun step () Bool (or
  (and (= op 0) (not stopped) (< (+ p r c) n) (< e n) (state (+ p 1) r c (+ e 1) false))
  (and (= op 1) (not stopped) (> p 0) (state (- p 1) (+ r 1) c e false))
  (and (= op 2) (not stopped) (> r 0) (state p (- r 1) (+ c 1) e false))
  (and (= op 3) (> c 0) (state p r (- c 1) e stopped))
  (and (= op 4) (> e p) (state p r c (- e 1) stopped))
  (and (= op 5) (not stopped) (state 0 0 c e true))
  (and (= op 6) (state p r c e stopped))))
(define-fun terminal () Bool (and stopped (= oldDebt 0)))
; 1 initial state is valid.
(push) (assert (> n 0)) (assert (not (inv 0 0 0 0 false))) (check-sat) (pop)
(assert (inv p r c e stopped))
; 2 arbitrary legal step preserves invariant.
(push) (assert step) (assert (not (inv pn rn cn en sn))) (check-sat) (pop)
; 3 STOP is monotone and no admission/publication/claim after STOP.
(push) (assert step) (assert stopped) (assert (or (not sn) (<= op 2))) (check-sat) (pop)
; 4 claim and producer pin survive STOP.
(push) (assert step) (assert (= op 5)) (assert (or (distinct cn c) (distinct en e))) (check-sat) (pop)
; 5 shutdown debt cannot increase.
(push) (assert step) (assert stopped) (assert (> newDebt oldDebt)) (check-sat) (pop)
; 6 finish and release decrease debt by exactly one.
(push) (assert step) (assert stopped) (assert (or (= op 3) (= op 4))) (assert (distinct newDebt (- oldDebt 1))) (check-sat) (pop)
; 7 a nonterminal stopped state always has an abstract discharge enabled.
(push) (assert stopped) (assert (> oldDebt 0)) (assert (not (or (> c 0) (> e p)))) (check-sat) (pop)
; 8 terminal excludes outstanding claimed or external work.
(push) (assert terminal) (assert (or (> c 0) (> e 0))) (check-sat) (pop)
; SAT controls: simultaneous claim and producer pin at STOP; both discharge kinds enabled.
(push) (assert step) (assert (= op 5)) (assert (> c 0)) (assert (> e 0)) (check-sat) (pop)
(push) (assert stopped) (assert (> c 0)) (assert (> e 0)) (assert step) (assert (= op 3)) (check-sat) (pop)
(push) (assert stopped) (assert (> c 0)) (assert (> e 0)) (assert step) (assert (= op 4)) (check-sat) (pop)
; Mutant controls: dropping a claim, ignoring external pin, post-stop reserve.
(push) (assert (not stopped)) (assert (> c 0)) (assert (state 0 0 0 e true)) (assert (distinct cn c)) (check-sat) (pop)
(push) (assert stopped) (assert (= c 0)) (assert (> e 0)) (assert (not terminal)) (check-sat) (pop)
(push) (assert stopped) (assert (< (+ p r c) n)) (assert (< e n)) (assert (state (+ p 1) r c (+ e 1) true)) (assert (not (inv pn rn cn en sn))) (check-sat) (pop)
