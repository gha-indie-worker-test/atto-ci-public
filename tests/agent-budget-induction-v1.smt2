; Abstract atomic transitions; Int arithmetic, bounded total, one child/one pending effect.
; Authenticated definitive receipt and admission are assumptions, not implemented here.
(set-logic QF_LIA)
(declare-const B Int)
(declare-const L Int)
(declare-const p Int)
(declare-const c Int)
(declare-const r Int)
(declare-const s Int)
(declare-const q Int)
(declare-const P Int)
(declare-const C Int)
(declare-const R Int)
(declare-const S Int)
(declare-const Q Int)
(declare-const x Int)
(declare-const op Int)
; outcome: 0 unknown, 1 authenticated success, 2 authenticated no-effect.
(declare-const outcome Int)
(define-fun inv ((a Int) (b Int) (h Int) (d Int) (phase Int)) Bool
  (and (<= 0 B 9223372036854775807) (<= 0 L B)
       (>= a 0) (>= b 0) (>= h 0) (>= d 0)
       (= (+ a b h d) B) (<= (+ b h d) L)
       (or (and (= phase 0) (= h 0))
           (and (or (= phase 1) (= phase 2)) (> h 0)))))
; op 0 grant, 1 return free credit, 2 prepare, 3 claim, 4 settle,
; 5 cancel prepared, 6 definitive no-effect refund, 7 crash/recover/unknown.
(define-fun transition () Bool
  (or
    (and (= op 0) (> x 0) (<= x p) (<= (+ c r s x) L)
         (= P (- p x)) (= C (+ c x)) (= R r) (= S s) (= Q q))
    (and (= op 1) (> x 0) (<= x c)
         (= P (+ p x)) (= C (- c x)) (= R r) (= S s) (= Q q))
    (and (= op 2) (= q 0) (> x 0) (<= x c)
         (= P p) (= C (- c x)) (= R x) (= S s) (= Q 1))
    (and (= op 3) (= q 1)
         (= P p) (= C c) (= R r) (= S s) (= Q 2))
    (and (= op 4) (= q 2) (= outcome 1)
         (= P p) (= C c) (= R 0) (= S (+ s r)) (= Q 0))
    (and (= op 5) (= q 1)
         (= P p) (= C (+ c r)) (= R 0) (= S s) (= Q 0))
    (and (= op 6) (= q 2) (= outcome 2)
         (= P p) (= C (+ c r)) (= R 0) (= S s) (= Q 0))
    (and (= op 7) (= P p) (= C c) (= R r) (= S s) (= Q q))))
; Base case for all admitted budgets.
(push)
(assert (<= 0 B 9223372036854775807)) (assert (<= 0 L B))
(assert (not (inv B 0 0 0 0))) (check-sat) (pop)
(assert (inv p c r s q))
(assert (<= 0 outcome 2))
(assert transition)
; Inductive preservation for arbitrary legal prestate, not a bounded state search.
(push) (assert (not (inv P C R S Q))) (check-sat) (pop)
; No signed i64 overflow in committed balances or aggregate child exposure.
(push) (assert (or (> P 9223372036854775807) (> C 9223372036854775807)
                   (> R 9223372036854775807) (> S 9223372036854775807)
                   (> (+ C R S) 9223372036854775807))) (check-sat) (pop)
; Settled charges never decrease.
(push) (assert (< S s)) (check-sat) (pop)
; A claimed effect without definitive evidence retains the reservation.
(push) (assert (= q 2)) (assert (= outcome 0))
(assert (or (not (= R r)) (not (= Q 2)) (not (= S s)))) (check-sat) (pop)
; No spending without a definitive claimed receipt.
(push) (assert (> S s)) (assert (or (not (= op 4)) (not (= outcome 1)) (not (= q 2)))) (check-sat) (pop)
; A success receipt cannot authorize a no-effect refund.
(push) (assert (= op 6)) (assert (= outcome 1)) (check-sat) (pop)
; No release of reserved balance merely by returning free credit.
(push) (assert (= op 1)) (assert (or (not (= R r)) (not (= Q q)))) (check-sat) (pop)
; Feasibility witnesses: settlement and definitive no-effect refund are reachable transitions.
(push) (assert (= op 4)) (assert (= B 2)) (assert (= r 1)) (check-sat) (pop)
(push) (assert (= op 6)) (assert (= B 2)) (assert (= r 1)) (check-sat) (pop)
