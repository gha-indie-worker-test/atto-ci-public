; Two independently sealed actors, one receipt per actor, two shared physical pools.
; Arbitrary nonnegative integer vector costs and positive capacities.
; Stage 0 vacant, 1 queued, 2 executing, 3 releasing, 4 released, 5 quarantined.
; This is an atomic reference composition, not a proof of allocator or scheduler code.
(set-logic ALL)
(declare-datatypes ((L 0)) (((local (phase Int) (ordinary Bool) (sealed Bool)))))
(declare-datatypes ((S 0)) (((mk (a L) (b L) (u Int) (v Int)))))
(declare-const cap0 Int)
(declare-const cap1 Int)
(declare-const a0 Int)
(declare-const a1 Int)
(declare-const b0 Int)
(declare-const b1 Int)
(declare-const x S)
(declare-const y S)
(declare-const sourceA Bool)
(declare-const sourceB Bool)
(define-fun held ((l L)) Bool (or (and (<= 1 (phase l)) (<= (phase l) 3)) (= (phase l) 5)))
(define-fun ready ((l L)) Bool (and (sealed l) (not (held l))))
(define-fun rank ((l L)) Int (ite (= (phase l) 1) 3 (ite (= (phase l) 2) 2 (ite (= (phase l) 3) 1 0))))
(define-fun valid ((l L)) Bool (and (<= 0 (phase l)) (<= (phase l) 5) (=> (sealed l) (ordinary l))))
(define-fun budget () Bool
 (and (> cap0 0) (> cap1 0) (>= a0 0) (>= a1 0) (>= b0 0) (>= b1 0) (> (+ a0 a1) 0) (> (+ b0 b1) 0)))
(define-fun inv ((s S)) Bool
 (and budget (valid (a s)) (valid (b s))
  (= (u s) (+ (ite (held (a s)) a0 0) (ite (held (b s)) b0 0)))
  (= (v s) (+ (ite (held (a s)) a1 0) (ite (held (b s)) b1 0)))
  (<= 0 (u s)) (<= (u s) cap0) (<= 0 (v s)) (<= (v s) cap1)))
(define-fun admit ((l L) (source Bool) (used0 Int) (used1 Int) (cost0 Int) (cost1 Int)) Bool
 (and (= (phase l) 0) (not (sealed l)) (or source (not (ordinary l)))
      (<= (+ used0 cost0) cap0) (<= (+ used1 cost1) cap1)))
(define-fun localstep ((l L) (n L) (source Bool) (used0 Int) (used1 Int) (cost0 Int) (cost1 Int)) Bool
 (or
  (and (admit l source used0 used1 cost0 cost1) (= n (local 1 (ordinary l) (sealed l))))
  (and (= (phase l) 1) (not (sealed l)) (or source (not (ordinary l))) (= n (local 2 (ordinary l) (sealed l))))
  (and (or (= (phase l) 1) (= (phase l) 2)) (= n (local 3 (ordinary l) (sealed l))))
  (and (= (phase l) 3) (= n (local 4 (ordinary l) (sealed l))))
  (and (= (phase l) 3) (= n (local 5 (ordinary l) (sealed l))))
  (and (not (ordinary l)) (= n (local (phase l) true (sealed l))))
  (and (not (sealed l)) (= n (local (phase l) true true)))))
(define-fun delta ((l L) (n L) (cost Int)) Int
 (- (ite (held n) cost 0) (ite (held l) cost 0)))
(define-fun stepA ((s S) (t S)) Bool
 (and (localstep (a s) (a t) sourceA (u s) (v s) a0 a1)
      (= (b s) (b t))
      (= (u t) (+ (u s) (delta (a s) (a t) a0)))
      (= (v t) (+ (v s) (delta (a s) (a t) a1)))))
(define-fun stepB ((s S) (t S)) Bool
 (and (localstep (b s) (b t) sourceB (u s) (v s) b0 b1)
      (= (a s) (a t))
      (= (u t) (+ (u s) (delta (b s) (b t) b0)))
      (= (v t) (+ (v s) (delta (b s) (b t) b1)))))
(define-fun step ((s S) (t S)) Bool (or (stepA s t) (stepB s t)))
; 10 safety obligations (UNSAT).
(push) (assert budget) (assert (not (inv (mk (local 0 false false) (local 0 false false) 0 0)))) (check-sat) (pop)
(push) (assert (inv x)) (assert (step x y)) (assert (not (inv y))) (check-sat) (pop)
(push) (assert (inv x)) (assert (stepA x y)) (assert (distinct (b x) (b y))) (check-sat) (pop)
(push) (assert (inv x)) (assert (step x y)) (assert (= (phase (a x)) 5)) (assert (distinct (phase (a y)) 5)) (check-sat) (pop)
(push) (assert (inv x)) (assert (stepA x y)) (assert (= (phase (a y)) 5)) (assert (or (distinct (u x) (u y)) (distinct (v x) (v y)))) (check-sat) (pop)
(push) (assert (inv x)) (assert (stepA x y)) (assert (or (< (u y) (u x)) (< (v y) (v x)))) (assert (not (and (= (phase (a x)) 3) (= (phase (a y)) 4)))) (check-sat) (pop)
(push) (assert (inv x)) (assert (stepA x y)) (assert (sealed (a x))) (assert (or (not (sealed (a y))) (>= (rank (a y)) (rank (a x))))) (check-sat) (pop)
(push) (assert (inv x)) (assert (step x y)) (assert (ready (a x))) (assert (not (ready (a y)))) (check-sat) (pop)
(push) (assert (inv x)) (assert (ready (a x))) (assert (ready (b x))) (assert (or (distinct (u x) 0) (distinct (v x) 0))) (check-sat) (pop)
(push) (assert (inv x)) (assert (= (u x) 0)) (assert (= (v x) 0)) (assert (or (held (a x)) (held (b x)))) (check-sat) (pop)
; 6 nonvacuity/counterexample witnesses (SAT).
(push) (assert (inv x)) (assert (stepA x y)) (assert (= (phase (a x)) 3)) (assert (= (phase (a y)) 5)) (assert (sealed (a x))) (assert (= (rank (a y)) 0)) (assert (not (ready (a y)))) (check-sat) (pop)
(push) (assert (inv x)) (assert (= (phase (a x)) 5)) (assert (stepB x y)) (assert (= (phase (b x)) 0)) (assert (= (phase (b y)) 1)) (check-sat) (pop)
(push) (assert (inv x)) (assert (stepA x y)) (assert (= (phase (a x)) 3)) (assert (= (phase (a y)) 4)) (assert (held (b y))) (assert (or (> (u y) 0) (> (v y) 0))) (check-sat) (pop)
(push) (assert (inv x)) (assert (= (phase (a x)) 0)) (assert (not (sealed (a x)))) (assert (not (ordinary (a x)))) (assert (<= (+ (u x) a0) cap0)) (assert (> (+ (v x) a1) cap1)) (assert (not (admit (a x) sourceA (u x) (v x) a0 a1))) (check-sat) (pop)
(push) (assert (inv x)) (assert (= (phase (a x)) 3)) (assert (not (inv (mk (local 5 (ordinary (a x)) (sealed (a x))) (b x) (- (u x) a0) (- (v x) a1))))) (check-sat) (pop)
(push) (assert (inv x)) (assert (sealed (a x))) (assert (sealed (b x))) (assert (= (rank (a x)) 0)) (assert (= (rank (b x)) 0)) (assert (= (phase (a x)) 5)) (assert (or (> (u x) 0) (> (v x) 0))) (check-sat) (pop)
