; Atomic one-owner, two-scope abstraction of owner-lease lifecycle v1.
; Integer counts are unbounded; no token IDs, pointer escape, memory ordering,
; scheduler progress, or production implementation refinement is modeled.
(set-logic ALL)
(declare-datatype S ((mk (phase Int) (opened Bool) (a Bool) (b Bool)
  (ar Int) (aw Int) (br Int) (bw Int) (dr Int) (dw Int))))
(define-fun readers ((s S)) Int (+ (ar s) (br s) (dr s)))
(define-fun writers ((s S)) Int (+ (aw s) (bw s) (dw s)))
(define-fun invariant ((s S)) Bool
 (and (<= 0 (phase s) 2)
  (>= (ar s) 0) (>= (aw s) 0) (>= (br s) 0) (>= (bw s) 0)
  (>= (dr s) 0) (>= (dw s) 0)
  (<= (writers s) 1) (=> (> (writers s) 0) (= (readers s) 0))
  (=> (not (a s)) (= (+ (ar s) (aw s)) 0))
  (=> (not (b s)) (= (+ (br s) (bw s)) 0))
  (=> (not (opened s)) (= (+ (dr s) (dw s)) 0))
  (=> (= (phase s) 2) (and (not (opened s)) (not (a s)) (not (b s))
    (= (+ (readers s) (writers s)) 0)))))
(define-fun initial () S (mk 0 true false false 0 0 0 0 0 0))
; Canonical scope A operations; B is the symmetric transition under swap.
(define-fun swap ((s S)) S
 (mk (phase s) (opened s) (b s) (a s) (br s) (bw s) (ar s) (aw s) (dr s) (dw s)))
(define-fun enabled ((s S) (op Int)) Bool
 (or
  (and (= op 0) (= (phase s) 0) (not (a s)))
  (and (= op 1) (a s) (= (+ (ar s) (aw s)) 0))
  (and (= op 2) (= (phase s) 0) (opened s) (a s) (= (writers s) 0))
  (and (= op 3) (= (phase s) 0) (opened s) (a s) (= (+ (readers s) (writers s)) 0))
  (and (= op 4) (a s) (> (ar s) 0))
  (and (= op 5) (a s) (> (aw s) 0))
  (and (= op 6) (< (phase s) 2) (opened s) (a s) (= (writers s) 0))
  (and (= op 7) (< (phase s) 2) (opened s) (a s) (= (+ (readers s) (writers s)) 0))
  (and (= op 8) (> (dr s) 0))
  (and (= op 9) (> (dw s) 0))
  (and (= op 10) (< (phase s) 2) (opened s) (a s) (= (+ (dr s) (dw s)) 0))
  (and (= op 11) (= (phase s) 0))
  (and (= op 12) (= (phase s) 1) (not (a s)) (not (b s)) (= (+ (readers s) (writers s)) 0))))
(define-fun step ((s S) (op Int)) S
 (ite (enabled s op)
  (mk (ite (= op 11) 1 (ite (= op 12) 2 (phase s)))
      (and (opened s) (distinct op 10) (distinct op 12))
      (ite (= op 0) true (ite (= op 1) false (a s))) (b s)
      (+ (ar s) (ite (= op 2) 1 (ite (= op 4) (- 1) 0)))
      (+ (aw s) (ite (= op 3) 1 (ite (= op 5) (- 1) 0)))
      (br s) (bw s)
      (+ (dr s) (ite (= op 6) 1 (ite (= op 8) (- 1) 0)))
      (+ (dw s) (ite (= op 7) 1 (ite (= op 9) (- 1) 0)))) s))
(declare-const s S)
(declare-const op Int)
; UNSAT: base, induction, symmetry, denied-state identity, retired absorption.
(push) (assert (not (invariant initial))) (check-sat) (pop)
(push) (assert (and (invariant s) (not (invariant (step s op))))) (check-sat) (pop)
(push) (assert (and (invariant s) (not (invariant (swap s))))) (check-sat) (pop)
(push) (assert (and (not (enabled s op)) (distinct (step s op) s))) (check-sat) (pop)
(push) (assert (and (invariant s) (= (phase s) 2) (distinct (step s op) s))) (check-sat) (pop)
; UNSAT: no guest acquire during retirement; tracked lease prevents scope exit.
(push) (assert (and (invariant s) (= (phase s) 1) (or (= op 2) (= op 3)) (enabled s op))) (check-sat) (pop)
(push) (assert (and (invariant s) (> (+ (ar s) (aw s)) 0) (enabled s 1))) (check-sat) (pop)
; SAT: mutation witnesses, not valid transition proofs.
(push) (assert (and (invariant s) (= (phase s) 0) (opened s) (a s) (> (writers s) 0)
 (not (invariant (mk (phase s) (opened s) (a s) (b s) (+ (ar s) 1) (aw s) (br s) (bw s) (dr s) (dw s)))))) (check-sat) (pop)
(push) (assert (and (invariant s) (a s) (> (ar s) 0)
 (not (invariant (mk (phase s) (opened s) false (b s) (ar s) (aw s) (br s) (bw s) (dr s) (dw s)))))) (check-sat) (pop)
(push) (assert (and (invariant s) (opened s) (> (+ (dr s) (dw s)) 0)
 (not (invariant (mk (phase s) false (a s) (b s) (ar s) (aw s) (br s) (bw s) (dr s) (dw s)))))) (check-sat) (pop)
; SAT: reachable tracked lease survives unregister; direct issue during retirement;
; clean retirement and valid two-reader acquisition via scope symmetry.
(push) (assert (and (not (opened (step (step (step initial 0) 2) 10))) (= (ar (step (step (step initial 0) 2) 10)) 1))) (check-sat) (pop)
(push) (assert (= (dr (step (step (step initial 0) 11) 6)) 1)) (check-sat) (pop)
(push) (assert (= (phase (step (step initial 11) 12)) 2)) (check-sat) (pop)
(push) (assert (= (readers (swap (step (step (swap (step (step initial 0) 2)) 0) 2))) 2)) (check-sat) (pop)
