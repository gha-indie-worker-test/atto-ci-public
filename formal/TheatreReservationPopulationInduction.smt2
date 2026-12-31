; Arbitrarily many distinct transaction identities, one exclusive resource.
; Select one identity; the rest are abstracted by exact phase counts.
; Phases: 0 idle, 1 prepared, 2 committed, 3 applied, 4 aborted.
; Effect count tracks durable exactly-once markers, not external effects.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const idle Int)
(declare-const prep Int)
(declare-const commit Int)
(declare-const applied Int)
(declare-const abort Int)
(declare-const p Int)
(declare-const effects Int)
(declare-const op Int)
(define-fun active ((x Int)) Int (ite (or (= x 1) (= x 2)) 1 0))
(define-fun marked ((x Int)) Int (ite (= x 3) 1 0))
(define-fun invariant ((x Int) (e Int)) Bool
 (and (<= 0 x 4) (<= (+ prep commit (active x)) 1)
 (= e (+ applied (marked x))) (<= 0 e n)))
(assert (and (>= n 1) (>= idle 0) (>= prep 0) (>= commit 0)
 (>= applied 0) (>= abort 0) (= (- n 1) (+ idle prep commit applied abort))
 (invariant p effects) (<= 0 op 4)))
; prepare, commit, apply, abort, crash. Denied actions and crashes stutter.
(define-fun next () Int
 (ite (and (= op 0) (= p 0) (= (+ prep commit) 0)) 1
 (ite (and (= op 1) (= p 1)) 2
 (ite (and (= op 2) (= p 2)) 3
 (ite (and (= op 3) (or (= p 0) (= p 1))) 4 p)))))
(define-fun newEffects () Int (+ effects (ite (and (= p 2) (= next 3)) 1 0)))
; 1 inductive closure for arbitrary population and any selected identity
(push)
(assert (not (invariant next newEffects)))
(check-sat)
(pop)
; 2 committed decision cannot abort, regress, or re-prepare
(push)
(assert (= p 2))
(assert (not (or (= next 2) (= next 3))))
(check-sat)
(pop)
; 3 applied outcome and marker are absorbing
(push)
(assert (= p 3))
(assert (or (not (= next 3)) (not (= newEffects effects))))
(check-sat)
(pop)
; 4 crash preserves phase and effect count
(push)
(assert (= op 4))
(assert (or (not (= next p)) (not (= newEffects effects))))
(check-sat)
(pop)
; 5 feasible apply at arbitrary population abstraction
(push)
(assert (= op 2))
(assert (= p 2))
(assert (= next 3))
(check-sat)
(pop)
; 6 mutant: prepare without checking another owner
(push)
(assert (= p 0))
(assert (= op 0))
(assert (= (+ prep commit) 1))
(assert (not (invariant 1 effects)))
(check-sat)
(pop)
; 7 mutant: application marker omitted
(push)
(assert (= p 2))
(assert (= op 2))
(assert (not (invariant next effects)))
(check-sat)
(pop)
; 8 mutant: repeated apply increments marker again
(push)
(assert (= p 3))
(assert (= op 2))
(assert (not (invariant next (+ effects 1))))
(check-sat)
(pop)
