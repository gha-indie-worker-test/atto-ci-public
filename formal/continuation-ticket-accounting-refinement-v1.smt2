; One distinguished one-shot ticket plus arbitrary aggregate other reservations.
; Abstract atomic operations; trusted settlement; no physical reclamation or runtime proof.
(set-logic QF_LIA)
(declare-const epoch Int)
(declare-const gen Int)
(declare-const issued Bool)
(declare-const held Bool)
(declare-const other_active Int)
(declare-const other_draining Int)
(declare-const cap Int)
(declare-const op Int) ; issue=0 settle=1 other reserve=2 other active settle=3 other draining settle=4 upgrade=5
(define-fun active () Int (+ other_active (ite (and held (= gen epoch)) 1 0)))
(define-fun draining () Int (+ other_draining (ite (and held (< gen epoch)) 1 0)))
(define-fun used () Int (+ active draining))
(define-fun inv () Bool
 (and (<= 0 epoch) (<= 0 other_active) (<= 0 other_draining)
      (=> held issued) (=> issued (and (<= 0 gen) (<= gen epoch)))
      (=> (not issued) (= gen (- 1))) (<= used cap)))
(define-fun enabled () Bool
 (or (and (= op 0) (not issued) (< used cap))
     (and (= op 1) held)
     (and (= op 2) (< used cap))
     (and (= op 3) (> other_active 0))
     (and (= op 4) (> other_draining 0)) (= op 5)))
(define-fun epoch_n () Int (+ epoch (ite (= op 5) 1 0)))
(define-fun gen_n () Int (ite (= op 0) epoch gen))
(define-fun issued_n () Bool (or issued (= op 0)))
(define-fun held_n () Bool (or (= op 0) (and held (not (= op 1)))))
(define-fun oa_n () Int (ite (= op 5) 0 (+ other_active (ite (= op 2) 1 (ite (= op 3) (- 1) 0)))))
(define-fun od_n () Int (ite (= op 5) (+ other_active other_draining) (- other_draining (ite (= op 4) 1 0))))
(define-fun active_n () Int (+ oa_n (ite (and held_n (= gen_n epoch_n)) 1 0)))
(define-fun draining_n () Int (+ od_n (ite (and held_n (< gen_n epoch_n)) 1 0)))
(define-fun used_n () Int (+ active_n draining_n))
(define-fun inv_n () Bool
 (and (<= 0 epoch_n) (<= 0 oa_n) (<= 0 od_n)
      (=> held_n issued_n) (=> issued_n (and (<= 0 gen_n) (<= gen_n epoch_n)))
      (=> (not issued_n) (= gen_n (- 1))) (<= used_n cap)))
; 1. Initial state.
(push) (assert (= epoch 0)) (assert (= gen (- 1))) (assert (not issued)) (assert (not held))
(assert (= other_active 0)) (assert (= other_draining 0)) (assert (<= 0 cap))
(assert (not inv)) (check-sat) (pop)
; 2. Inductiveness.
(push) (assert inv) (assert enabled) (assert (not inv_n)) (check-sat) (pop)
; 3. Aggregate simulation of the prior model: reserve, settle active/draining, upgrade.
(push) (assert inv) (assert enabled)
(assert (not (and
 (= active_n (ite (= op 5) 0 (+ active (ite (or (= op 0) (= op 2)) 1 (ite (or (= op 3) (and (= op 1) (= gen epoch))) (- 1) 0)))))
 (= draining_n (ite (= op 5) (+ draining active) (- draining (ite (or (= op 4) (and (= op 1) (< gen epoch))) 1 0)))))))
(check-sat) (pop)
; 4. Issued ticket generation is immutable.
(push) (assert inv) (assert enabled) (assert issued) (assert (not (= gen_n gen))) (check-sat) (pop)
; 5. A released distinguished ticket cannot be reissued or settled again.
(push) (assert inv) (assert enabled) (assert issued) (assert (not held))
(assert (or (= op 0) (= op 1))) (check-sat) (pop)
; 6. Upgrade preserves distinguished lease and transfers aggregate counts.
(push) (assert inv) (assert enabled) (assert (= op 5))
(assert (or (not (= held held_n)) (not (= used used_n)) (not (= active_n 0)))) (check-sat) (pop)
; 7. Positive witness: settlement of held ticket from an earlier epoch.
(push) (assert inv) (assert enabled) (assert (= op 1)) (assert (< gen epoch)) (check-sat) (pop)
; 8. Positive witness: upgrade with held current ticket and other draining reservations.
(push) (assert inv) (assert enabled) (assert (= op 5)) (assert held) (assert (= gen epoch)) (assert (> other_draining 0)) (check-sat) (pop)
; 9. Negative control: weaken one-shot issue gate; reissue after settlement becomes possible.
(push) (assert inv) (assert (= op 0)) (assert issued) (assert (not held)) (assert (< used cap)) (check-sat) (pop)
; 10. Negative control: weaken settlement gate; a repeat settlement becomes possible.
(push) (assert inv) (assert (= op 1)) (assert issued) (assert (not held)) (check-sat) (pop)
