; Finite publication budgets, unbounded integers, serialized SC actions.
; State flags: 0 RUNNING, 1 PARKING, 2 PARKED, 3 RUNNABLE.
(set-logic ALL)
(declare-datatype S ((st (pc Int) (flag Int) (q Int) (done Int)
                          (a Int) (b Int) (pa Int) (pb Int))))
(declare-const L Int)
(declare-const s S)
(declare-const t S)
(assert (>= L 0))
(define-fun valid ((x S)) Bool
  (and (<= 0 (a x)) (<= (a x) L) (<= 0 (b x)) (<= (b x) L)
       (<= 0 (pa x)) (<= (pa x) 1) (<= 0 (pb x)) (<= (pb x) 1)
       (<= (pa x) (a x)) (<= (pb x) (b x))
       (<= 0 (q x)) (<= 0 (done x)) (= (+ (a x) (b x)) (+ (q x) (done x)))
       (or (and (or (= (pc x) 0) (= (pc x) 1)) (or (= (flag x) 0) (= (flag x) 3)))
           (and (= (pc x) 2) (or (= (flag x) 1) (= (flag x) 3)))
           (and (or (= (pc x) 3) (= (pc x) 4)) (or (= (flag x) 2) (= (flag x) 3))))
       (=> (and (= (pc x) 4) (= (flag x) 2) (> (q x) 0)) (> (+ (pa x) (pb x)) 0))))
; Pending producer wake counts as one remaining stage; unpublished work as two.
(define-fun stages ((x S)) Int (+ (* 2 (- L (a x))) (pa x) (* 2 (- L (b x))) (pb x)))
(define-fun local ((x S)) Int
  (ite (= (pc x) 0) (ite (= (flag x) 3) 7 6)
  (ite (= (pc x) 1) (ite (= (flag x) 3) 8 (ite (> (q x) 0) 11 5))
  (ite (= (pc x) 2) (ite (= (flag x) 3) 8 (ite (> (q x) 0) 10 4))
  (ite (= (pc x) 3) (ite (= (flag x) 3) 8 (ite (> (q x) 0) 9 3))
       (ite (= (flag x) 3) 7 0))))))
(define-fun rank ((x S)) Int (+ (* 32 (stages x)) (* 16 (q x)) (local x)))
(define-fun next ((x S) (y S) (mode Int)) Bool
  (let ((p (pc x)) (f (flag x)) (n (q x)) (d (done x))
        (u (a x)) (v (b x)) (i (pa x)) (j (pb x)))
    (let ((wake (ite (or (and (= mode 1) (= f 2)) (and (= mode 2) (= f 1))) f 3)))
      (or
        (and (= i 0) (< u L) (= y (st p f (+ n 1) d (+ u 1) v 1 j)))
        (and (= j 0) (< v L) (= y (st p f (+ n 1) d u (+ v 1) i 1)))
        (and (= i 1) (= y (st p wake n d u v 0 j)))
        (and (= j 1) (= y (st p wake n d u v i 0)))
        (and (= p 0) (= f 3) (= y (st 0 0 n d u v i j)))
        (and (= p 0) (= f 0) (> n 0) (= y (st 0 0 (- n 1) (+ d (ite (= mode 4) 0 1)) u v i j)))
        (and (= p 0) (= f 0) (= n 0) (= y (st 1 0 n d u v i j)))
        (and (= p 1) (or (= f 0) (= mode 3)) (= y (st 2 1 n d u v i j)))
        (and (= p 1) (not (or (= f 0) (= mode 3))) (= y (st 0 f n d u v i j)))
        (and (= p 2) (= f 1) (= y (st 3 2 n d u v i j)))
        (and (= p 2) (not (= f 1)) (= y (st 0 f n d u v i j)))
        (and (= p 3) (= y (st 4 (ite (and (= f 2) (> n 0) (not (= mode 2)) (not (= mode 3))) 3 f) n d u v i j)))
        (and (= p 4) (= f 3) (= y (st 0 0 n d u v i j)))))))
(define-fun enabled ((x S)) Bool
  (or (< (a x) L) (< (b x) L) (> (pa x) 0) (> (pb x) 0)
      (not (and (= (pc x) 4) (= (flag x) 2)))))
(define-fun terminal ((x S)) Bool
  (and (= (a x) L) (= (b x) L) (= (pa x) 0) (= (pb x) 0)
       (= (q x) 0) (= (done x) (* 2 L)) (= (pc x) 4) (= (flag x) 2)))
; 5 safety obligations: base, inductive invariant, nonnegative rank,
; strict decrease, and every terminal configuration is fully drained.
(push) (assert (not (valid (st 0 0 0 0 0 0 0 0)))) (check-sat) (pop)
(assert (valid s))
(push) (assert (next s t 0)) (assert (not (valid t))) (check-sat) (pop)
(push) (assert (< (rank s) 0)) (check-sat) (pop)
(push) (assert (next s t 0)) (assert (>= (rank t) (rank s))) (check-sat) (pop)
(push) (assert (not (enabled s))) (assert (not (terminal s))) (check-sat) (pop)
; Nonvacuity witnesses: publication, resume, and fully drained terminal.
(push) (assert (next s t 0)) (assert (> (q t) (q s))) (check-sat) (pop)
(push) (assert (= (pc s) 4)) (assert (= (flag s) 3)) (assert (next s t 0)) (assert (= (pc t) 0)) (check-sat) (pop)
(push) (assert (> L 0)) (assert (terminal s)) (check-sat) (pop)
; Actual mutated transition definitions: omitted parked wake, omitted recheck,
; overwritten wake (rank violation), and lost consumption accounting.
(push) (assert (next s t 1)) (assert (not (valid t))) (check-sat) (pop)
(push) (assert (next s t 2)) (assert (not (valid t))) (check-sat) (pop)
(push) (assert (next s t 3)) (assert (>= (rank t) (rank s))) (check-sat) (pop)
(push) (assert (next s t 4)) (assert (not (valid t))) (check-sat) (pop)
