; Shared receipt-slot budget for a sequence of mutually disjoint selected pools.
; No refunds during the sequence; each eligible reservation consumes exactly one
; available nonretired slot, even if its charge is zero. Pool eligibility is
; fixed by initial capacity and disjoint selection. This is an abstract count
; induction, not physical reclamation or implementation linearizability.
(set-logic QF_LIA)
(declare-const S Int)
(declare-const k Int)
(declare-const used Int)
(declare-const eligible Bool)
(define-fun min2 ((a Int)(b Int)) Int (ite (<= a b) a b))
(define-fun take ((u Int)(e Bool)) Bool (and e (< u S)))
(define-fun next ((u Int)(e Bool)) Int (+ u (ite (take u e) 1 0)))
(assert (>= S 0))
(assert (>= k 0))
(assert (= used (min2 k S)))
; Base and inductive step establish accepted prefix count=min(eligible count,S).
(push)(assert (distinct (min2 0 S) 0))(check-sat)(pop)
(push)(assert (distinct (next used eligible) (min2 (+ k (ite eligible 1 0)) S)))(check-sat)(pop)
(push)(assert (or (< (next used eligible) 0) (> (next used eligible) S)))(check-sat)(pop)
(push)(assert (<= (+ k (ite eligible 1 0)) S))(assert (distinct (take used eligible) eligible))(check-sat)(pop)
(declare-const a Bool)
(declare-const b Bool)
; Occupancy is invariant under swapping two reservations.
(push)(assert (distinct (next (next used a) b) (next (next used b) a)))(check-sat)(pop)
; Enough free slots implies identity-specific admission is invariant too.
(push)(assert (<= (+ used (ite a 1 0) (ite b 1 0)) S))
(assert (or (distinct (take used a) (take (next used b) a)) (distinct (take used b) (take (next used a) b))))(check-sat)(pop)
; Witness: same count, different winner when exactly one slot remains.
(push)(assert (= S 1))(assert (= k 0))(assert a)(assert b)
(assert (distinct (take used a) (take (next used b) a)))
(assert (= (next (next used a) b) (next (next used b) a)))(check-sat)(pop)
; Witness: eligible zero charge is not represented as absent; slot is consumed.
(push)(assert (= S 1))(assert (= k 0))(assert eligible)(assert (= (next used eligible) 1))(check-sat)(pop)
