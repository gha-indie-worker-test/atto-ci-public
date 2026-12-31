; Abstract aggregate code-generation leases, arbitrary nonnegative counts.
; Atomic transitions, one upgrade, trusted generation and quiescence inputs.
; No runtime refinement, machine memory ordering, liveness or hardware claim.
(set-logic QF_LIA)
(declare-const current Int)
(declare-const old_count Int)
(declare-const new_count Int)
(declare-const cap Int)
(declare-const old_resident Bool)
(declare-const op Int) ; acquire old/new=0/1, release old/new=2/3, upgrade=4, retire=5
(declare-const lease_generation Int)
(declare-const quiet Bool)
(define-fun invariant () Bool
  (and (or (= current 0) (= current 1))
       (<= 0 old_count) (<= 0 new_count) (<= 0 cap)
       (<= (+ old_count new_count) cap)
       (=> (= current 0) (and old_resident (= new_count 0)))
       (=> (not old_resident) (and (= current 1) (= old_count 0)))))
(define-fun enabled () Bool
  (or (and (= op 0) (= current 0) old_resident (< (+ old_count new_count) cap))
      (and (= op 1) (= current 1) (< (+ old_count new_count) cap))
      (and (= op 2) (= lease_generation 0) quiet (> old_count 0))
      (and (= op 3) (= lease_generation 1) quiet (> new_count 0))
      (and (= op 4) (= current 0))
      (and (= op 5) (= current 1) old_resident (= old_count 0))))
(define-fun next_current () Int (ite (= op 4) 1 current))
(define-fun next_old () Int (+ old_count (ite (= op 0) 1 (ite (= op 2) (- 1) 0))))
(define-fun next_new () Int (+ new_count (ite (= op 1) 1 (ite (= op 3) (- 1) 0))))
(define-fun next_resident () Bool (and old_resident (not (= op 5))))
(define-fun next_invariant () Bool
  (and (or (= next_current 0) (= next_current 1))
       (<= 0 next_old) (<= 0 next_new) (<= (+ next_old next_new) cap)
       (=> (= next_current 0) (and next_resident (= next_new 0)))
       (=> (not next_resident) (and (= next_current 1) (= next_old 0)))))
; 1. Initial state satisfies the invariant for any nonnegative capacity.
(push)
(assert (and (= current 0) (= old_count 0) (= new_count 0) old_resident (<= 0 cap)))
(assert (not invariant)) (check-sat) (pop)
; 2. Inductiveness for every enabled transition and arbitrary counts.
(push) (assert invariant) (assert enabled) (assert (not next_invariant)) (check-sat) (pop)
; 3. Old code cannot retire while a retained lease exists.
(push) (assert invariant) (assert enabled) (assert (= op 5)) (assert (> old_count 0)) (check-sat) (pop)
; 4. A release requires quiescence and an exactly matching generation.
(push) (assert invariant) (assert enabled)
(assert (or (and (= op 2) (or (not quiet) (not (= lease_generation 0))))
            (and (= op 3) (or (not quiet) (not (= lease_generation 1))))))
(check-sat) (pop)
; 5. Upgrade changes neither retained lease count nor residency.
(push) (assert invariant) (assert enabled) (assert (= op 4))
(assert (or (not (= old_count next_old)) (not (= new_count next_new)) (not next_resident)))
(check-sat) (pop)
; 6. Old generation cannot acquire a new lease after upgrade.
(push) (assert invariant) (assert enabled) (assert (= current 1)) (assert (= op 0)) (check-sat) (pop)
; 7. Positive witness: upgrade can retain arbitrarily many old leases (example 2).
(push) (assert invariant) (assert enabled) (assert (= op 4)) (assert (= old_count 2)) (check-sat) (pop)
; 8. Positive witness: old retirement after all old leases release; new lease stays live.
(push) (assert invariant) (assert enabled) (assert (= op 5)) (assert (= new_count 1)) (check-sat) (pop)
; 9. Negative control: weakened retirement omits zero-count gate.
(push) (assert invariant) (assert (= op 5)) (assert (= current 1)) (assert old_resident)
(assert (> old_count 0)) (assert (not next_invariant)) (check-sat) (pop)
; 10. Negative control: weakened release omits quiescence gate.
(push) (assert invariant) (assert (= op 2)) (assert (= lease_generation 0))
(assert (> old_count 0)) (assert (not quiet)) (check-sat) (pop)
; 11. Negative control: weakened release omits generation binding.
(push) (assert invariant) (assert (= op 2)) (assert quiet)
(assert (> old_count 0)) (assert (= lease_generation 1)) (check-sat) (pop)
