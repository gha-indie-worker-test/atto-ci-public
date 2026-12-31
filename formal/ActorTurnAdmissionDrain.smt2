; HOST_ONLY: aggregate physical-turn admission with in-flight publication.
(set-logic QF_LIA)
(declare-const N Int)
(declare-const M Int)
(declare-const p Int) ; begun, no slot yet
(declare-const u Int) ; reserved, unpublished
(declare-const c Int) ; committed, not returned
(declare-const l Int) ; returned, still held
(declare-const sealed Bool)
(declare-const op Int)
(define-fun inv ((P Int) (U Int) (C Int) (L Int)) Bool
 (and (<= 0 P) (<= 0 U) (<= 0 C) (<= 0 L)
      (<= (+ P U C) M) (<= (+ U C L) N)))
(define-fun inflight () Int (+ p u c))
(define-fun occupied () Int (+ u c l))
(define-fun quiet () Bool (and sealed (= inflight 0) (= occupied 0)))
; begin, reserve, abandon, commit, rollback, return, release, seal.
(define-fun enabled () Bool
 (or (and (= op 0) (not sealed) (< inflight M))
     (and (= op 1) (> p 0) (< occupied N))
     (and (= op 2) (> p 0))
     (and (= op 3) (> u 0) (not sealed))
     (and (= op 4) (> u 0) sealed)
     (and (= op 5) (> c 0))
     (and (= op 6) (> l 0))
     (and (= op 7) (not sealed))))
(define-fun p2 () Int (+ p (ite (= op 0) 1 0) (- (ite (or (= op 1) (= op 2)) 1 0))))
(define-fun u2 () Int (+ u (ite (= op 1) 1 0) (- (ite (or (= op 3) (= op 4)) 1 0))))
(define-fun c2 () Int (+ c (ite (= op 3) 1 0) (- (ite (= op 5) 1 0))))
(define-fun l2 () Int (+ l (ite (= op 5) 1 0) (- (ite (= op 6) 1 0))))
(define-fun sealed2 () Bool (or sealed (= op 7)))
(define-fun quiet2 () Bool (and sealed2 (= (+ p2 u2 c2) 0) (= (+ u2 c2 l2) 0)))
(define-fun before () Bool (inv p u c l))
(push) (assert (>= N 0)) (assert (>= M 0)) (assert (not (inv 0 0 0 0))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (not (inv p2 u2 c2 l2))) (check-sat) (pop)
(push) (assert sealed) (assert enabled) (assert (or (= op 0) (= op 3))) (check-sat) (pop)
(push) (assert sealed) (assert (not sealed2)) (check-sat) (pop)
(push) (assert before) (assert quiet) (assert enabled) (check-sat) (pop)
(push) (assert before) (assert quiet) (assert (or (> p 0) (> u 0) (> c 0) (> l 0))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 7)) (assert (or (not (= p p2)) (not (= u u2)) (not (= c c2)) (not (= l l2)))) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 5)) (assert (not (= occupied (+ u2 c2 l2)))) (check-sat) (pop)
; A successful commit before seal may return after seal; still physically held.
(push) (assert before) (assert sealed) (assert (= op 5)) (assert enabled) (assert quiet2) (check-sat) (pop)
; Counterexamples to checking only occupied slots, or only returned claims.
(push) (assert before) (assert sealed) (assert (= occupied 0)) (assert (> p 0)) (assert (not quiet)) (check-sat) (pop)
(push) (assert before) (assert sealed) (assert (= l 0)) (assert (> c 0)) (assert (not quiet)) (check-sat) (pop)
; All eight operations nonvacuous, including delayed return after seal.
(push) (assert before) (assert enabled) (assert (= op 0)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 1)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 2)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 3)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 4)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 5)) (assert sealed) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 6)) (check-sat) (pop)
(push) (assert before) (assert enabled) (assert (= op 7)) (check-sat) (pop)
