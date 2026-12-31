; Arbitrary plan length, a selected rank in a strictly ordered immutable plan.
; The resource belongs to a transaction iff active and within acquired prefix.
; A successful application records its effect exactly once and releases ownership.
; This is an abstract per-resource induction, not a SQLite refinement proof.
(set-logic QF_LIA)
(declare-const length Int)
(declare-const rank Int)
(declare-const prefix Int)
(declare-const phase Int)
(declare-const owner Bool)
(declare-const effect Int)
(declare-const op Int)
(define-fun inv ((p Int) (s Int) (o Bool) (e Int)) Bool
 (and (<= 0 p length) (<= 0 s 3)
 (=> (or (= s 1) (= s 2)) (= p length))
 (= o (and (<= s 1) (<= rank p)))
 (= e (ite (= s 2) 1 0))))
(assert (and (> length 0) (<= 1 rank length) (<= 0 op 4) (inv prefix phase owner effect)))
; acquire next free rank, commit complete plan, apply, abort, crash.
(declare-const free Bool)
(define-fun acquire () Bool (and (= op 0) (= phase 0) (< prefix length) free))
(define-fun nextPrefix () Int (ite acquire (+ prefix 1) prefix))
(define-fun nextPhase () Int
 (ite (and (= op 1) (= phase 0) (= prefix length)) 1
 (ite (and (= op 2) (= phase 1)) 2
 (ite (and (= op 3) (= phase 0)) 3 phase))))
(define-fun nextOwner () Bool
 (ite (or (= nextPhase 2) (= nextPhase 3)) false
 (or owner (and acquire (= rank (+ prefix 1))))))
(define-fun nextEffect () Int (+ effect (ite (and (= phase 1) (= nextPhase 2)) 1 0)))
; 1 arbitrary prefix/phase induction
(push)
(assert (not (inv nextPrefix nextPhase nextOwner nextEffect)))
(check-sat)
(pop)
; 2 incomplete plan cannot commit
(push)
(assert (= phase 0))
(assert (< prefix length))
(assert (= nextPhase 1))
(check-sat)
(pop)
; 3 committed resources cannot release before apply
(push)
(assert (= phase 1))
(assert (not (= op 2)))
(assert (not nextOwner))
(check-sat)
(pop)
; 4 terminal effects never repeat
(push)
(assert (= phase 2))
(assert (distinct nextEffect effect))
(check-sat)
(pop)
; 5 crash preserves state
(push)
(assert (= op 4))
(assert (or (distinct nextPrefix prefix) (distinct nextPhase phase) (distinct nextOwner owner) (distinct nextEffect effect)))
(check-sat)
(pop)
; 6 feasible complete-plan application
(push)
(assert (= phase 1))
(assert (= op 2))
(assert (= nextPhase 2))
(check-sat)
(pop)
; 7 mutant: allow incomplete commit
(push)
(assert (= phase 0))
(assert (< prefix length))
(assert (not (inv prefix 1 owner effect)))
(check-sat)
(pop)
; 8 mutant: release on commitment
(push)
(assert (= phase 1))
(assert (not (inv prefix phase false effect)))
(check-sat)
(pop)
; 9 mutant: retain a resource after application
(push)
(assert (= phase 1))
(assert (= op 2))
(assert (not (inv nextPrefix nextPhase true nextEffect)))
(check-sat)
(pop)
; 10 mutant: omit effect marker
(push)
(assert (= phase 1))
(assert (= op 2))
(assert (not (inv nextPrefix nextPhase nextOwner effect)))
(check-sat)
(pop)
