; Abstract checked SQL hole evaluation/binding protocol. No implementation
; refinement claim: assumes the runtime follows these guarded transitions.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const e Int)
(declare-const b Int)
(declare-const state Int)
(declare-const e2 Int)
(declare-const b2 Int)
(declare-const state2 Int)
(declare-const event Int)
(declare-const k Int)
(declare-const ec Int)
(declare-const bc Int)
(declare-const ec2 Int)
(declare-const bc2 Int)
; state 0 active, 1 failed (absorbing), 2 execution admitted (absorbing).
; e counts evaluation attempts, including an attempt that fails.
; b counts successful bindings. k is an arbitrary hole index.
(assert (and (<= 0 n) (<= n 1024) (<= 0 b) (<= b e) (<= e n)
             (<= (- e b) 1) (<= 0 state) (<= state 2)
             (=> (= state 2) (and (= e n) (= b n)))))
(assert (and (<= 0 k) (< k n) (= ec (ite (< k e) 1 0)) (= bc (ite (< k b) 1 0))))
; 0 evaluation succeeds, 1 evaluation fails, 2 bind succeeds, 3 bind fails,
; 4 execution admitted, 5 terminal state stutters. No retries.
(assert (or
  (and (= event 0) (= state 0) (= e b) (< e n) (= e2 (+ e 1)) (= b2 b) (= state2 0))
  (and (= event 1) (= state 0) (= e b) (< e n) (= e2 (+ e 1)) (= b2 b) (= state2 1))
  (and (= event 2) (= state 0) (= e (+ b 1)) (= e2 e) (= b2 (+ b 1)) (= state2 0))
  (and (= event 3) (= state 0) (= e (+ b 1)) (= e2 e) (= b2 b) (= state2 1))
  (and (= event 4) (= state 0) (= e n) (= b n) (= e2 e) (= b2 b) (= state2 2))
  (and (= event 5) (not (= state 0)) (= e2 e) (= b2 b) (= state2 state))))
(assert (= ec2 (+ ec (ite (and (or (= event 0) (= event 1)) (= k e)) 1 0))))
(assert (= bc2 (+ bc (ite (and (= event 2) (= k b)) 1 0))))
; 1. Preserve bounded progress, with at most one pending evaluation.
(push)
(assert (not (and (<= 0 b2) (<= b2 e2) (<= e2 n) (<= (- e2 b2) 1))))
(check-sat)
(pop)
; 2. Preserve exact evaluation-attempt count for every arbitrary index.
(push)
(assert (not (= ec2 (ite (< k e2) 1 0))))
(check-sat)
(pop)
; 3. Preserve exact successful binding count for every arbitrary index.
(push)
(assert (not (= bc2 (ite (< k b2) 1 0))))
(check-sat)
(pop)
; 4. No binding before the corresponding evaluation, or duplicate attempts.
(push)
(assert (not (and (<= 0 bc2) (<= bc2 ec2) (<= ec2 1))))
(check-sat)
(pop)
; 5. Admitted execution implies every hole was evaluated and bound once.
(push)
(assert (= state2 2))
(assert (not (and (= e2 n) (= b2 n) (= ec2 1) (= bc2 1))))
(check-sat)
(pop)
; 6. Failed/committed states are absorbing, including per-hole counts.
(push)
(assert (not (= state 0)))
(assert (not (and (= state2 state) (= e2 e) (= b2 b) (= ec2 ec) (= bc2 bc))))
(check-sat)
(pop)
; 7. A failure cannot admit execution in the same step.
(push)
(assert (or (= event 1) (= event 3)))
(assert (not (= state2 1)))
(check-sat)
(pop)
; 8. Non-vacuity: a valid two-hole partial state can evaluate next hole.
(push)
(assert (and (= n 2) (= e 1) (= b 1) (= state 0) (= k 1) (= event 0)))
(check-sat)
(pop)
