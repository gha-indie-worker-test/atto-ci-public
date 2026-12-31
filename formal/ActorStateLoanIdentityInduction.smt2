; HOST_ONLY: one arbitrary physical turn slot, exact triple identity.
; Mathematical counters with explicit machine limit; fresh allocation, never wrap.
(set-logic QF_LIA)
(declare-const G Int)
(declare-const T Int)
(declare-const L Int)
(declare-const M Int)
(declare-const active Bool)
(declare-const held Bool)
(declare-const qG Int)
(declare-const qT Int)
(declare-const qL Int)
(declare-const op Int)
(define-fun inv ((g Int) (t Int) (l Int) (a Bool) (h Bool)) Bool
 (and (<= 1 g M) (<= 0 t M) (<= 0 l M) (=> a (> t 0)) (=> h (and a (> l 0)))))
(define-fun auth () Bool (and (= qG G) (= qT T) (= qL L) held active))
; Start turn, acquire loan, release exact ticket, end turn, restart incarnation.
(define-fun enabled () Bool
 (or (and (= op 0) (not active) (< T M))
     (and (= op 1) active (not held) (< L M))
     (and (= op 2) auth)
     (and (= op 3) active (not held))
     (and (= op 4) (not active) (not held) (< G M))))
(define-fun g2 () Int (+ G (ite (= op 4) 1 0)))
(define-fun t2 () Int (ite (= op 4) 0 (+ T (ite (= op 0) 1 0))))
(define-fun l2 () Int (ite (or (= op 0) (= op 4)) 0 (+ L (ite (= op 1) 1 0))))
(define-fun a2 () Bool (ite (= op 0) true (ite (= op 3) false active)))
(define-fun h2 () Bool (ite (= op 1) true (ite (= op 2) false held)))
(define-fun before () Bool (inv G T L active held))
; Base and inductive preservation.
(push) (assert (>= M 1)) (assert (not (inv 1 0 0 false false))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not (inv g2 t2 l2 a2 h2))) (check-sat) (pop)
; Release cannot accept a stale actor, turn, or loan epoch.
(push) (assert before) (assert enabled) (assert (= op 2)) (assert (not (= qG G))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 2)) (assert (not (= qT T))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 2)) (assert (not (= qL L))) (check-sat) (pop)
; A new loan in the same turn has a strictly newer loan epoch.
(push) (assert before) (assert enabled) (assert (= op 1)) (assert (not (> l2 L))) (check-sat) (pop)
; No reuse of a lexicographic identity on any issue/reset transition.
(push) (assert before) (assert enabled) (assert (or (= op 0) (= op 1) (= op 4)))
 (assert (not (or (> g2 G) (and (= g2 G) (> t2 T)) (and (= g2 G) (= t2 T) (> l2 L))))) (check-sat) (pop)
; Exhaustion denies allocation, and holding a loan denies end/restart.
(push) (assert before) (assert enabled) (assert (or (and (= op 0) (= T M)) (and (= op 1) (= L M)) (and (= op 4) (= G M)))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert held) (assert (or (= op 3) (= op 4))) (check-sat) (pop)
; Duplicate release immediately after successful release has no held authority.
(push) (assert before) (assert enabled) (assert (= op 2)) (assert h2) (check-sat) (pop)
; Mutation witnesses: actor-only, actor+turn only, and turn+loan only are insufficient.
(push) (assert before) (assert held) (assert (= qG G)) (assert (not (= qT T))) (check-sat) (pop)
(push) (assert before) (assert held) (assert (= qG G)) (assert (= qT T)) (assert (<= 1 qL)) (assert (< qL L)) (check-sat) (pop)
(push) (assert before) (assert held) (assert (= qT T)) (assert (= qL L)) (assert (<= 1 qG)) (assert (< qG G)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 0)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 1)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 2)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 3)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 4)) (check-sat) (pop)
