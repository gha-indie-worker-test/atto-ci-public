; Mathematical finite receipt ledger, arbitrary limit, atomic transitions.
; P(i) counts active IDs in [0,i). The recurrence and P(0)=0 define
; cardinality uniquely by ordinary integer induction on i.
; QF obligations use arbitrary observers x,y and the required instances
; of the universally quantified pre-invariant. No production refinement.
; Z3 4.8 rejects constant arrays under its QF_AUFLIA parser.
; ALL admits the same quantifier-free formulas and constant arrays.
(set-logic ALL)
(declare-const lim Int)
(declare-const next Int)
(declare-const count Int)
(declare-const active (Array Int Bool))
(declare-const P (Array Int Int))
(declare-const x Int)
(declare-const y Int)
(declare-const token Int)
(declare-const op Int)
(define-fun in-range ((i Int)) Bool (and (<= 0 i) (<= i lim)))
(define-fun support ((i Int)) Bool (=> (select active i) (and (<= 0 i) (< i next))))
(define-fun recurrence ((i Int)) Bool
  (=> (and (<= 0 i) (< i lim))
      (= (select P (+ i 1)) (+ (select P i) (ite (select active i) 1 0)))))
(define-fun mono ((i Int) (j Int)) Bool
  (=> (and (in-range i) (in-range j) (<= i j)) (<= (select P i) (select P j))))
(assert (and (> lim 0) (<= 0 count next lim) (= (select P 0) 0)
             (= (select P lim) count) (= (select P next) count)))
(assert (and (support x) (support next) (support token)
             (recurrence x) (recurrence next) (recurrence token)
             (mono x y) (mono 0 x) (mono x lim) (mono 0 (+ x 1)) (mono (+ x 1) lim)
             (mono x token) (mono (+ x 1) token) (mono (+ token 1) y)
             (mono 0 token) (mono (+ token 1) lim)
             (mono (+ token 1) x) (mono y token) (mono (+ token 1) next)))
; op 0 issue, 1 release, 2 reset an empty ledger, all else stutter.
; Lifecycle and token authentication guards are additional obligations elsewhere.
(define-fun issue () Bool (and (= op 0) (< next lim)))
(define-fun release () Bool (and (= op 1) (<= 0 token) (< token next) (select active token) (> count 0)))
(define-fun reset () Bool (and (= op 2) (= count 0)))
(define-fun next2 () Int (ite reset 0 (+ next (ite issue 1 0))))
(define-fun count2 () Int (ite reset 0 (+ count (ite issue 1 0) (- (ite release 1 0)))))
(define-fun active2 () (Array Int Bool)
  (ite reset ((as const (Array Int Bool)) false)
    (ite issue (store active next true) (ite release (store active token false) active))))
(define-fun P2 ((i Int)) Int
  (ite reset 0 (+ (select P i) (ite (and issue (< next i)) 1 0)
                             (- (ite (and release (< token i)) 1 0)))))
; 1-10: induction of support, recurrence, bounds, endpoints and monotonicity.
(push) (assert (select active2 x)) (assert (not (and (<= 0 x) (< x next2)))) (check-sat) (pop)
(push) (assert (and (<= 0 x) (< x lim))) (assert (distinct (P2 (+ x 1)) (+ (P2 x) (ite (select active2 x) 1 0)))) (check-sat) (pop)
(push) (assert (distinct (P2 0) 0)) (check-sat) (pop)
(push) (assert (distinct (P2 lim) count2)) (check-sat) (pop)
(push) (assert (distinct (P2 next2) count2)) (check-sat) (pop)
(push) (assert (not (<= 0 count2 next2 lim))) (check-sat) (pop)
(push) (assert (and (in-range x) (in-range y) (<= x y))) (assert (> (P2 x) (P2 y))) (check-sat) (pop)
(push) (assert (and (in-range x) (or (< (P2 x) 0) (> (P2 x) count2)))) (check-sat) (pop)
(push) (assert (= count 0)) (assert (select active x)) (check-sat) (pop)
; Post-state empty iff no active ID (forward direction, arbitrary observer).
(push) (assert (= count2 0)) (assert (select active2 x)) (check-sat) (pop)
; 11-14: no repeated release, reset is safe, fresh issuance, frame.
(push) (assert release) (assert (select active2 token)) (check-sat) (pop)
(push) (assert reset) (assert (or (select active2 x) (distinct next2 0) (distinct count2 0))) (check-sat) (pop)
(push) (assert issue) (assert (or (select active next) (not (select active2 next)))) (check-sat) (pop)
(push) (assert release) (assert (distinct x token)) (assert (distinct (select active2 x) (select active x))) (check-sat) (pop)
; 15: reset cannot erase a nonempty ledger.
(push) (assert reset) (assert (> count 0)) (check-sat) (pop)
; 16-19: satisfiable transition controls, not global trace reachability.
(push) (assert (and (> lim 1000000) issue)) (check-sat) (pop)
(push) (assert (and release (= count 1) (= count2 0))) (check-sat) (pop)
(push) (assert (and reset (> next 0))) (check-sat) (pop)
(push) (assert (and (= op 1) (<= 0 token) (< token next) (not (select active token)) (not release) (> count 0))) (check-sat) (pop)
