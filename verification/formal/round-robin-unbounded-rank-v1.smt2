; General integer rank for cyclic scheduling, stable slots and eligibility.
; Abstracts atomic successful decisions, not a runtime or elapsed-time proof.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const c Int)
(declare-const s Int)
(declare-const t Int)
(assert (> n 0))
(assert (and (<= 0 c) (< c n) (<= 0 s) (< s n) (<= 0 t) (< t n)))
(define-fun dist ((from Int) (to Int)) Int
  (ite (>= to from) (- to from) (+ n (- to from))))
(define-fun ds () Int (dist c s))
(define-fun dt () Int (dist c t))
(define-fun next () Int (ite (= (+ s 1) n) 0 (+ s 1)))
; Target is continuously eligible, so the selected slot cannot rank after it.
(assert (<= ds dt))
; Distance lies in [0,N).
(push)
(assert (or (< dt 0) (>= dt n) (< ds 0) (>= ds n)))
(check-sat)
(pop)
; Equal cyclic distance implies identity.
(push)
(assert (= ds dt))
(assert (distinct s t))
(check-sat)
(pop)
; On any successful missed dispatch the rank strictly decreases.
(push)
(assert (distinct s t))
(assert (>= (dist next t) dt))
(check-sat)
(pop)
; Exact rank decrease, including wraparound.
(push)
(assert (distinct s t))
(assert (distinct (dist next t) (- dt ds 1)))
(check-sat)
(pop)
; At rank zero a successful decision cannot select another slot.
(push)
(assert (= dt 0))
(assert (distinct s t))
(check-sat)
(pop)
; Nonvacuity: legal wrapped decision misses target.
(push)
(assert (= n 4))(assert (= c 3))(assert (= s 3))(assert (= t 1))
(check-sat)
(pop)
; Mutant: keep original cursor after missed dispatch; rank fails to decrease.
(push)
(assert (= n 2))(assert (= c 0))(assert (= s 0))(assert (= t 1))
(assert (>= (dist c t) dt))
(check-sat)
(pop)
; Mutant: advance an extra slot, overshooting continuously eligible target.
(push)
(assert (= n 3))(assert (= c 0))(assert (= s 0))(assert (= t 1))
(assert (>= (dist 2 t) dt))
(check-sat)
(pop)
