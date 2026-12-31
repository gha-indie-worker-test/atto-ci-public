; Atomic cleanup claim/complete model; one in-flight ticket per generation.
; No claim is reissued in a generation. Generations are monotonic, unbounded.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const p Int)
(declare-const w Int)
(declare-const s Int)
(declare-const f Int)
(declare-const g Int)
(declare-const tg Int)
(declare-const ti Int)
(declare-const tw Int)
(declare-const cw Int)
(declare-const n2 Int)
(declare-const c Bool)
(define-fun active ((x Int)) Int (ite (= x 0) 0 1))
(define-fun inv ((k Int) (q Int) (x Int) (u Int) (v Int) (epoch Int)) Bool
  (and (>= k 0) (>= q 0) (<= 0 x) (<= x 2) (>= u 0) (>= v 0)
       (>= epoch 1) (= (+ q (active x) u v) k)))
(define-fun claim ((q Int) (x Int) (worker Int)) Bool
  (and (> q 0) (= x 0) (<= 1 worker) (<= worker 2)))
(define-fun admit ((epoch Int) (q Int) (x Int)) Bool
  (and (distinct x 0) (= tg epoch) (= ti q) (= tw x)))
(define-fun done () Bool (and (= p 0) (= w 0)))
(assert (inv n p w s f g))
; Claim preserves accounting and yields an in-range ticket index.
(push) (assert (claim p w cw))
 (assert (not (and (inv n (- p 1) cw s f g) (>= (- p 1) 0) (< (- p 1) n)))) (check-sat) (pop)
; Another atomic claim cannot be admitted before completion.
(push) (assert (claim p w cw)) (assert (claim (- p 1) cw tw)) (check-sat) (pop)
; Both completion outcomes preserve accounting.
(push) (assert (admit g p w)) (assert (not (inv n p 0 (+ s 1) f g))) (check-sat) (pop)
(push) (assert (admit g p w)) (assert (not (inv n p 0 s (+ f 1) g))) (check-sat) (pop)
; Duplicate, wrong epoch, wrong slot, and wrong worker completions cannot be admitted.
(push) (assert (admit g p w)) (assert (admit g p 0)) (check-sat) (pop)
(push) (assert (distinct tg g)) (assert (admit g p w)) (check-sat) (pop)
(push) (assert (distinct ti p)) (assert (admit g p w)) (check-sat) (pop)
(push) (assert (distinct tw w)) (assert (admit g p w)) (check-sat) (pop)
; The previous ticket cannot complete the next older resource, even with same worker.
(push) (assert (admit g p w)) (assert (> p 0)) (assert (admit g (- p 1) w)) (check-sat) (pop)
; Generation advance is permitted only after all attempts are accounted for.
(push) (assert done) (assert (distinct (+ s f) n)) (check-sat) (pop)
(push) (assert done) (assert (>= n2 0)) (assert (not (inv n2 n2 0 0 0 (+ g 1)))) (check-sat) (pop)
; A previous-generation token is rejected even if the index and worker repeat.
(push) (assert (= tg g)) (assert (admit (+ g 1) p w)) (check-sat) (pop)
; Latching cancellation does not retire an active claim or change its identity.
(define-fun cancelled ((old Bool)) Bool (or old true))
(push) (assert (not (and (cancelled c) (= (cancelled (cancelled c)) (cancelled c))
                        (inv n p w s f g)))) (check-sat) (pop)
; Counterexamples for weakened completion predicates and dropped in-flight state.
(push) (assert (distinct w 0)) (assert (= ti p)) (assert (= tw w)) (assert (< tg g)) (check-sat) (pop)
(push) (assert (distinct w 0)) (assert (= tg g)) (assert (= tw w)) (assert (> ti p)) (assert (< ti n)) (check-sat) (pop)
(push) (assert (distinct w 0)) (assert (= tg g)) (assert (= ti p)) (assert (distinct tw w)) (assert (<= 1 tw)) (assert (<= tw 2)) (check-sat) (pop)
(push) (assert (distinct w 0)) (assert (not (inv n p 0 s f g))) (check-sat) (pop)
