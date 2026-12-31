; Serialized owner-lane abstraction: one staged outcome, one demand.
; Tokens are mathematical monotone integers; finite exhaustion and physical IO are separate.
(set-logic QF_LIA)
(declare-const staged Bool)
(declare-const active Bool)
(declare-const retired Bool)
(declare-const abandoned Bool)
(declare-const token Int)
(declare-const last Int)
(declare-const supplied Int)
(declare-const op Int) ; 0 reserve, 1 publish, 2 retire, 3 abandon, 4 dispatch
(assert (and (<= 0 op) (<= op 4)))
(define-fun inv ((a Bool) (r Bool) (b Bool) (t Int) (l Int)) Bool
 (and (<= 0 l) (=> a (and (> t 0) (= t l) (not (and r b)))) (=> (not a) (and (not r) (not b)))))
(define-fun exact () Bool (and active (= token supplied)))
(define-fun reserve () Bool (and (= op 0) (not active)))
(define-fun retire () Bool (and (= op 2) exact (not retired)))
(define-fun lose () Bool (and (= op 3) exact (not abandoned)))
(define-fun consume () Bool (and (= op 4) exact retired (not abandoned) staged))
(define-fun clear () Bool (or consume (and retire abandoned) (and lose retired)))
(define-fun na () Bool (or reserve (and active (not clear))))
(define-fun nr () Bool (and na (not reserve) (or retired retire)))
(define-fun nb () Bool (and na (not reserve) (or abandoned lose)))
(define-fun nl () Int (ite reserve (+ last 1) last))
(define-fun nt () Int (ite reserve nl token))
(define-fun ns () Bool (and (or staged (= op 1)) (not consume)))
; Base and induction
(push) (assert (not (inv false false false 0 0))) (check-sat) (pop)
(assert (inv active retired abandoned token last))
(push) (assert (not (inv na nr nb nt nl))) (check-sat) (pop)
; A loser or reserve cannot consume a previously staged outcome.
(push) (assert (and staged (or (= op 0) (= op 3)) (not ns))) (check-sat) (pop)
; A stale token cannot mutate demand identity or consume, on token operations.
(push) (assert (and (>= op 2) (not exact)
 (or consume (not (= na active)) (not (= nr retired)) (not (= nb abandoned)) (not (= nt token)) (not (= ns staged))))) (check-sat) (pop)
; Consumption implies exact, retired, live demand and staged input.
(push) (assert (and consume (not (and exact retired (not abandoned) staged)))) (check-sat) (pop)
; No new demand before the old carrier is retired/cleared.
(push) (assert (and active (not retired) (= op 0) (or reserve (not (= nt token))))) (check-sat) (pop)
; Fresh successor cannot reuse old identity.
(push) (assert (and reserve (<= nt last))) (check-sat) (pop)
; Defect witnesses: eager reserve, dispatch before retirement, stale token dispatch.
(push) (assert (and staged reserve)) (check-sat) (pop)
(push) (assert (and (= op 4) exact (not retired) (not abandoned) staged)) (check-sat) (pop)
(push) (assert (and (= op 4) active retired (not abandoned) staged (not exact))) (check-sat) (pop)
