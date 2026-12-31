; Abstract one-slot refinement: r is the sum of all OTHER retained charges.
; Assumes a serialized transition, immutable positive reservation weights,
; and a trusted physical-quiescence predicate. Not a runtime refinement proof.
(set-logic QF_LIA)
(declare-const phase Int) ; 0 free, 1 running, 2 parked, 3 cleanup
(declare-const op Int) ; 0 admit, 1 park, 2 resume, 3 cleanup, 4 release
(declare-const r Int)
(declare-const weight Int)
(declare-const cap Int)
(declare-const used Int)
(declare-const quiet Bool)
(define-fun invariant () Bool
  (and (<= 0 phase) (<= phase 3) (<= 0 r)
       (< 0 weight) (<= weight 4294967295)
       (<= 0 cap) (<= cap 4294967295)
       (= used (+ r (ite (= phase 0) 0 weight)))
       (<= 0 used) (<= used cap)))
(define-fun enabled () Bool
  (or (and (= op 0) (= phase 0) (<= weight (- cap used)))
      (and (= op 1) (= phase 1))
      (and (= op 2) (= phase 2))
      (and (= op 3) (or (= phase 1) (= phase 2)))
      (and (= op 4) (= phase 3) quiet)))
(define-fun next-phase () Int
  (ite (= op 0) 1 (ite (= op 1) 2 (ite (= op 2) 1 (ite (= op 3) 3 0)))))
(define-fun next-used () Int
  (ite (= op 0) (+ used weight) (ite (= op 4) (- used weight) used)))
; 1. Initial all-free state: no retained charge.
(push) (assert invariant) (assert (= phase 0)) (assert (= r 0))
(assert (not (= used 0))) (check-sat) (pop)
; 2. Arbitrary enabled single-slot transition preserves accounting and quota.
(push) (assert invariant) (assert enabled)
(assert (not (and (<= 0 next-phase) (<= next-phase 3)
  (= next-used (+ r (ite (= next-phase 0) 0 weight)))
  (<= 0 next-used) (<= next-used cap)))) (check-sat) (pop)
; 3. Park, resume and cleanup retain the entire reservation.
(push) (assert invariant) (assert enabled) (assert (and (<= 1 op) (<= op 3)))
(assert (or (= next-phase 0) (not (= next-used used)))) (check-sat) (pop)
; 4. Release requires cleanup and physical quiescence.
(push) (assert invariant) (assert enabled) (assert (= op 4))
(assert (or (not (= phase 3)) (not quiet))) (check-sat) (pop)
; 5. Release exactly once: a freed slot cannot immediately release again.
(push) (assert invariant) (assert enabled) (assert (= op 4))
(assert (= next-phase 3)) (check-sat) (pop)
; 6. Exact budget fit is admitted, not spuriously rejected.
(push) (assert invariant) (assert (= phase 0)) (assert (= op 0))
(assert (= weight (- cap used))) (assert (not enabled)) (check-sat) (pop)
; 7. Mutation control: omit admission headroom check.
(push) (assert invariant) (assert (= phase 0)) (assert (= op 0))
(assert (> next-used cap)) (check-sat) (pop)
; 8. Mutation control: reclaim on park, breaking accounting.
(push) (assert invariant) (assert enabled) (assert (= op 1))
(assert (not (= (- used weight) (+ r weight)))) (check-sat) (pop)
; 9. Mutation control: omit quiescence gate in cleanup.
(push) (assert invariant) (assert (= phase 3)) (assert (= op 4))
(assert (not quiet)) (check-sat) (pop)
(reset)
(set-logic QF_BV)
(declare-const used (_ BitVec 32))
(declare-const weight (_ BitVec 32))
(declare-const cap (_ BitVec 32))
; 10. Under the headroom rule the unsigned 32-bit sum cannot wrap.
(push) (assert (bvule used cap)) (assert (bvule weight (bvsub cap used)))
(assert (not (= ((_ zero_extend 1) (bvadd used weight))
                (bvadd ((_ zero_extend 1) used) ((_ zero_extend 1) weight)))))
(check-sat) (pop)
; 11. The guarded sum is at most cap.
(push) (assert (bvule used cap)) (assert (bvule weight (bvsub cap used)))
(assert (bvugt (bvadd used weight) cap)) (check-sat) (pop)
; 12. A release with retained weight cannot underflow.
(push) (assert (bvule weight used))
(assert (not (= ((_ zero_extend 1) (bvsub used weight))
                (bvsub ((_ zero_extend 1) used) ((_ zero_extend 1) weight)))))
(check-sat) (pop)
; 13. Mutation control: without headroom, unsigned sum can wrap.
(push) (assert (bvule used cap))
(assert (not (= ((_ zero_extend 1) (bvadd used weight))
                (bvadd ((_ zero_extend 1) used) ((_ zero_extend 1) weight)))))
(check-sat) (pop)
