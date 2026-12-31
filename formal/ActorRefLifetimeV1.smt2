; Abstract authenticated reference admission; not an allocator or runtime proof.
(set-logic QF_LIA)
(declare-const origin Int)
(declare-const owner Int)
(declare-const caller Int)
(declare-const issued_epoch Int)
(declare-const actor_epoch Int)
(declare-const issued_slot Int)
(declare-const live_slot Int)
(declare-const issued_gen Int)
(declare-const live_gen Int)
(declare-const live Bool)
(declare-const trusted Bool)
(declare-const pinned Bool)
(declare-const frame_live Bool)
(declare-const turn_live Bool)
(declare-const issued_turn Int)
(declare-const current_turn Int)
(declare-const stop Bool)
(declare-const pins Int)
(declare-const callbacks Int)
(declare-const frames Int)
(declare-const max_gen Int)
(assert (and (> issued_epoch 0) (> actor_epoch 0) (> issued_slot 0) (> live_slot 0) (> issued_gen 0) (> live_gen 0) (<= 0 pins) (<= 0 callbacks) (<= 0 frames) (> max_gen 1) (<= live_gen max_gen) (<= issued_gen max_gen)))
(define-fun local-ref () Bool (and trusted live (= origin owner) (= owner caller) (= issued_epoch actor_epoch) (= issued_slot live_slot) (= issued_gen live_gen)))
(define-fun scratch-ref () Bool (and local-ref turn_live (= issued_turn current_turn)))
(define-fun resume-ref () Bool (and local-ref frame_live pinned))
(define-fun reclaim () Bool (and stop (= pins 0) (= callbacks 0) (= frames 0)))
; 1-7: reject wrong origin, caller, incarnation, allocation slot, generation, dead allocation and unauthenticated witness.
(push) (assert local-ref) (assert (distinct origin owner)) (check-sat) (pop)
(push) (assert local-ref) (assert (distinct caller owner)) (check-sat) (pop)
(push) (assert local-ref) (assert (distinct issued_epoch actor_epoch)) (check-sat) (pop)
(push) (assert local-ref) (assert (distinct issued_slot live_slot)) (check-sat) (pop)
(push) (assert local-ref) (assert (distinct issued_gen live_gen)) (check-sat) (pop)
(push) (assert local-ref) (assert (not live)) (check-sat) (pop)
(push) (assert local-ref) (assert (not trusted)) (check-sat) (pop)
; 8-11: scratch and continuation lifetime.
(push) (assert scratch-ref) (assert (distinct issued_turn current_turn)) (check-sat) (pop)
(push) (assert scratch-ref) (assert (not turn_live)) (check-sat) (pop)
(push) (assert resume-ref) (assert (not pinned)) (check-sat) (pop)
(push) (assert resume-ref) (assert (not frame_live)) (check-sat) (pop)
; 12-13: STOP must close admission and all outstanding holders must drain.
(push) (assert reclaim) (assert (not stop)) (check-sat) (pop)
(push) (assert reclaim) (assert (or (> pins 0) (> callbacks 0) (> frames 0))) (check-sat) (pop)
; 14-15: strictly increasing allocation generation until retirement; no wrap.
(push) (assert (< live_gen max_gen)) (assert (<= (+ live_gen 1) live_gen)) (check-sat) (pop)
(push) (assert (< live_gen max_gen)) (assert (> (+ live_gen 1) max_gen)) (check-sat) (pop)
; Positive controls: admission and drained reclaim are satisfiable.
(push) (assert local-ref) (assert scratch-ref) (assert resume-ref) (check-sat) (pop)
(push) (assert reclaim) (check-sat) (pop)
; Mutants: omitted origin permits same-number alias across actors.
(push) (assert (and trusted live (= owner caller) (= issued_epoch actor_epoch) (= issued_slot live_slot) (= issued_gen live_gen) (distinct origin owner))) (check-sat) (pop)
; Generation-only admission allows restart ABA.
(push) (assert (and trusted live (= origin owner) (= owner caller) (= issued_slot live_slot) (= issued_gen live_gen) (distinct issued_epoch actor_epoch))) (check-sat) (pop)
; Reuse without generation fencing allows stale same-slot ref.
(push) (assert (and trusted live (= origin owner) (= owner caller) (= issued_epoch actor_epoch) (= issued_slot live_slot) (< issued_gen live_gen))) (check-sat) (pop)
; Missing turn/physical pin permits expired scratch or unpinned resume.
(push) (assert local-ref) (assert (not turn_live)) (check-sat) (pop)
(push) (assert local-ref) (assert frame_live) (assert (not pinned)) (check-sat) (pop)
; STOP alone is not quiescence.
(push) (assert stop) (assert (> callbacks 0)) (check-sat) (pop)
; Wrap mutant revalidates ancient generation one.
(push) (assert (= live_gen max_gen)) (assert (= issued_gen 1)) (assert (= (ite (= live_gen max_gen) 1 (+ live_gen 1)) issued_gen)) (check-sat) (pop)
