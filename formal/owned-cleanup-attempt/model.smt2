; Unbounded compact ownership snapshot: index 0 oldest, n-1 newest.
; p unclaimed; a is 1 iff one destructor is in flight.
; s/f count completed successful/failed attempts; c is cancellation latched.
(set-logic QF_LIA)
(declare-const n Int)
(declare-const p Int)
(declare-const a Int)
(declare-const s Int)
(declare-const f Int)
(declare-const c Bool)
(define-fun inv ((q Int) (b Int) (u Int) (v Int)) Bool
  (and (>= n 0) (>= q 0) (or (= b 0) (= b 1))
       (>= u 0) (>= v 0) (= (+ q b u v) n)))
(define-fun rank ((q Int) (b Int)) Int (+ (* 2 q) b))
; Initialization for every nonnegative n.
(push) (assert (>= n 0)) (assert (not (inv n 0 0 0))) (check-sat) (pop)
(assert (inv p a s f))
; Claim newest unclaimed compact index p-1; no second in-flight claim.
(push) (assert (= a 0)) (assert (> p 0))
 (assert (not (inv (- p 1) 1 s f))) (check-sat) (pop)
(push) (assert (= a 0)) (assert (> p 0))
 (assert (not (and (>= (- p 1) 0) (< (- p 1) n)
                   (< (rank (- p 1) 1) (rank p a))))) (check-sat) (pop)
; Successful or failed completion both retire the claimed index, no retry.
(push) (assert (= a 1)) (assert (not (inv p 0 (+ s 1) f))) (check-sat) (pop)
(push) (assert (= a 1)) (assert (not (inv p 0 s (+ f 1)))) (check-sat) (pop)
(push) (assert (= a 1)) (assert (not (< (rank p 0) (rank p a)))) (check-sat) (pop)
; Terminal accounting and nonnegative ranking.
(push) (assert (= p 0)) (assert (= a 0)) (assert (not (= (+ s f) n))) (check-sat) (pop)
(push) (assert (< (rank p a) 0)) (check-sat) (pop)
; Cancellation only latches; repeated requests are stuttering steps.
(define-fun cancel ((old Bool)) Bool (or old true))
(push) (assert (not (and (cancel c) (= (cancel (cancel c)) (cancel c))))) (check-sat) (pop)
; Mutation witnesses: retry by restoring p while recording failure;
; omit failure accounting; claim while already in flight.
(push) (assert (= a 1)) (assert (not (inv (+ p 1) 0 s (+ f 1)))) (check-sat) (pop)
(push) (assert (= a 1)) (assert (not (inv p 0 s f))) (check-sat) (pop)
(push) (assert (= a 1)) (assert (> p 0)) (assert (not (inv (- p 1) 1 s f))) (check-sat) (pop)
