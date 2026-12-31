; Single incarnation, stable accounting domain; abstract transition, not C/JS refinement.
(set-logic QF_LIA)
(define-fun max () Int 9223372036854775807)
(declare-const known Bool)
(declare-const a Int)
(declare-const f Int)
(declare-const present Bool)
(declare-const x Int)
(declare-const y Int)
(declare-const clock-ok Bool)
(define-fun pair-ok ((allocated Int) (freed Int)) Bool (and (<= 0 freed) (<= freed allocated) (<= allocated max)))
(define-fun invariant () Bool (and (=> known (pair-ok a f)) (=> (not known) (and (= a 0) (= f 0)))))
(define-fun admit () Bool (and clock-ok (or (not present) (and (pair-ok x y) (or (not known) (and (>= x a) (>= y f)))))))
(define-fun write () Bool (and admit present))
(define-fun nk () Bool (or known write))
(define-fun na () Int (ite write x a))
(define-fun nf () Int (ite write y f))
; 1 inductive invariant
(push)(assert invariant)(assert (not (and (=> nk (pair-ok na nf)) (=> (not nk) (and (= na 0) (= nf 0))))))(check-sat)(pop)
; 2 failure atomicity
(push)(assert invariant)(assert (not admit))(assert (or (distinct nk known) (distinct na a) (distinct nf f)))(check-sat)(pop)
; 3 unavailable observation retains high water
(push)(assert invariant)(assert (not present))(assert (or (distinct nk known) (distinct na a) (distinct nf f)))(check-sat)(pop)
; 4/5 cannot decrease either counter
(push)(assert invariant)(assert known)(assert admit)(assert present)(assert (< x a))(check-sat)(pop)
(push)(assert invariant)(assert known)(assert admit)(assert present)(assert (< y f))(check-sat)(pop)
; 6 invalid pair rejected
(push)(assert present)(assert admit)(assert (not (pair-ok x y)))(check-sat)(pop)
; 7 stale clock rejects
(push)(assert admit)(assert (not clock-ok))(check-sat)(pop)
; 8 available zero differs from absent
(push)(assert invariant)(assert (not known))(assert present)(assert admit)(assert (= x 0))(assert (= y 0))(assert nk)(check-sat)(pop)
; 9 max value accepted
(push)(assert invariant)(assert present)(assert admit)(assert (= x max))(assert (= y max))(check-sat)(pop)
; 10 defective missing allocated monotonicity
(push)(assert invariant)(assert known)(assert present)(assert clock-ok)(assert (pair-ok x y))(assert (>= y f))(assert (< x a))(check-sat)(pop)
; 11 defective missing freed monotonicity
(push)(assert invariant)(assert known)(assert present)(assert clock-ok)(assert (pair-ok x y))(assert (>= x a))(assert (< y f))(check-sat)(pop)
; 12 defective erasure on unsupported sample
(push)(assert invariant)(assert known)(assert (not present))(assert clock-ok)(assert (> a 0))(assert (distinct a 0))(check-sat)(pop)
