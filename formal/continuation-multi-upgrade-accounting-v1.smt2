; Aggregate reservation accounting across repeated abstract upgrades.
; Draining counts combine all previous generations; exact per-ticket identity,
; individual code reclamation, physical quiescence and memory ordering are outside scope.
(set-logic QF_LIA)
(declare-const active Int)
(declare-const draining Int)
(declare-const used Int)
(declare-const cap Int)
(declare-const epoch Int)
(declare-const op Int) ; 0 reserve, 1 settle active, 2 settle draining, 3 upgrade
(define-fun invariant () Bool
  (and (<= 0 active) (<= 0 draining) (<= 0 epoch)
       (= used (+ active draining)) (<= 0 used) (<= used cap)))
(define-fun enabled () Bool
  (or (and (= op 0) (< used cap))
      (and (= op 1) (> active 0))
      (and (= op 2) (> draining 0))
      (= op 3)))
(define-fun active_next () Int
  (ite (= op 3) 0 (+ active (ite (= op 0) 1 (ite (= op 1) (- 1) 0)))))
(define-fun draining_next () Int
  (ite (= op 3) (+ draining active) (- draining (ite (= op 2) 1 0))))
(define-fun used_next () Int
  (+ used (ite (= op 0) 1 (ite (or (= op 1) (= op 2)) (- 1) 0))))
(define-fun epoch_next () Int (+ epoch (ite (= op 3) 1 0)))
(define-fun next_invariant () Bool
  (and (<= 0 active_next) (<= 0 draining_next) (<= 0 epoch_next)
       (= used_next (+ active_next draining_next))
       (<= 0 used_next) (<= used_next cap)))
; Initial empty ledger satisfies invariant.
(push) (assert (= active 0)) (assert (= draining 0)) (assert (= used 0))
(assert (= epoch 0)) (assert (<= 0 cap)) (assert (not invariant)) (check-sat) (pop)
; Every enabled operation preserves the aggregate accounting invariant.
(push) (assert invariant) (assert enabled) (assert (not next_invariant)) (check-sat) (pop)
; Upgrade transfers all active reservations and does not alter used capacity.
(push) (assert invariant) (assert enabled) (assert (= op 3))
(assert (or (not (= draining_next (+ active draining))) (not (= used_next used))
            (not (= active_next 0)) (not (= epoch_next (+ epoch 1))))) (check-sat) (pop)
; At capacity no new reservation is admitted.
(push) (assert invariant) (assert enabled) (assert (= used cap)) (assert (= op 0)) (check-sat) (pop)
; Both settlement classes reduce the aggregate by exactly one.
(push) (assert invariant) (assert enabled) (assert (or (= op 1) (= op 2)))
(assert (not (= used_next (- used 1)))) (check-sat) (pop)
; Positive witness: another upgrade with both active and draining reservations.
(push) (assert invariant) (assert enabled) (assert (= op 3))
(assert (> epoch 1)) (assert (> active 0)) (assert (> draining 0)) (check-sat) (pop)
; Positive witness: reserve at the exact final free capacity unit.
(push) (assert invariant) (assert enabled) (assert (= op 0)) (assert (= used_next cap)) (check-sat) (pop)
; Negative control: an incorrect reset of draining reservations violates conservation.
(push) (assert invariant) (assert (= op 3)) (assert (> draining 0))
(assert (not (= used (+ 0 active)))) (check-sat) (pop)
; Negative control: dropping the reserve capacity guard permits overflow of the budget.
(push) (assert invariant) (assert (= op 0)) (assert (= used cap))
(assert (> used_next cap)) (check-sat) (pop)
