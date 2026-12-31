; Four-location residual dependency graph; one outgoing source per pending destination.
(set-logic QF_LIA)
(declare-const p0 Bool)(declare-const p1 Bool)(declare-const p2 Bool)(declare-const p3 Bool)
(declare-const s0 Int)(declare-const s1 Int)(declare-const s2 Int)(declare-const s3 Int)
(assert (and (<= 0 s0 3) (<= 0 s1 3) (<= 0 s2 3) (<= 0 s3 3)))
(assert (and (=> p0 (distinct s0 0)) (=> p1 (distinct s1 1)) (=> p2 (distinct s2 2)) (=> p3 (distinct s3 3))))
(define-fun active ((i Int)) Bool (ite (= i 0) p0 (ite (= i 1) p1 (ite (= i 2) p2 p3))))
(define-fun uses ((i Int)) Int (+ (ite (and p0 (= s0 i)) 1 0) (ite (and p1 (= s1 i)) 1 0) (ite (and p2 (= s2 i)) 1 0) (ite (and p3 (= s3 i)) 1 0)))
(define-fun blocked () Bool (and (=> p0 (> (uses 0) 0)) (=> p1 (> (uses 1) 0)) (=> p2 (> (uses 2) 0)) (=> p3 (> (uses 3) 0))))
(define-fun degree-ok () Bool (and (= (uses 0) (ite p0 1 0)) (= (uses 1) (ite p1 1 0)) (= (uses 2) (ite p2 1 0)) (= (uses 3) (ite p3 1 0))))
; No ready vertex => exactly one incoming use per pending vertex, none outside.
(push)(assert blocked)(assert (not degree-ok))(check-sat)(pop)
(push)(assert blocked)(assert (or (and p0 (not (active s0))) (and p1 (not (active s1))) (and p2 (not (active s2))) (and p3 (not (active s3)))))(check-sat)(pop)
; A ready destination cannot be a source of any remaining edge.
(declare-const d Int)(assert (<= 0 d 3))
(push)(assert (active d))(assert (= (uses d) 0))(assert (or (and p0 (= s0 d)) (and p1 (= s1 d)) (and p2 (= s2 d)) (and p3 (= s3 d))))(check-sat)(pop)
; Removing its edge reduces only that source's count; no underflow.
(define-fun source () Int (ite (= d 0) s0 (ite (= d 1) s1 (ite (= d 2) s2 s3))))
(push)(assert (active d))(assert (<= (uses source) 0))(check-sat)(pop)
; Reachability controls: residual two-cycle, two disjoint cycles, acyclic ready vertex, fanout.
(push)(assert blocked)(assert p0)(assert p1)(assert (not p2))(assert (not p3))(assert (= s0 1))(assert (= s1 0))(check-sat)(pop)
(push)(assert blocked)(assert p0)(assert p1)(assert p2)(assert p3)(assert (= s0 1))(assert (= s1 0))(assert (= s2 3))(assert (= s3 2))(check-sat)(pop)
(push)(assert p0)(assert (= (uses 0) 0))(check-sat)(pop)
(push)(assert (not blocked))(assert (> (uses 0) 1))(check-sat)(pop)
