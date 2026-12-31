; HOST_ONLY abstract inductive safety proof. N is an arbitrary positive integer.
; Counts 0..7 classify allocations by owner (4), task debt (2), message debt (1).
; Count 8 holds finalized allocations. Cancellation/publication preserve debt.
; One atomic abstract step; no implementation refinement, fairness, or GPU proof.
(set-logic QF_LIA)
(declare-const N Int)
(declare-const closed Bool)
(declare-const reset Bool)
(declare-const closed2 Bool)
(declare-const reset2 Bool)
(declare-const op Int)
(declare-const src Int)
(declare-const dst Int)
(declare-const c0 Int)
(declare-const c1 Int)
(declare-const c2 Int)
(declare-const c3 Int)
(declare-const c4 Int)
(declare-const c5 Int)
(declare-const c6 Int)
(declare-const c7 Int)
(declare-const c8 Int)
(declare-const d0 Int)
(declare-const d1 Int)
(declare-const d2 Int)
(declare-const d3 Int)
(declare-const d4 Int)
(declare-const d5 Int)
(declare-const d6 Int)
(declare-const d7 Int)
(declare-const d8 Int)
(define-fun count ((i Int)) Int
  (ite (= i 0) c0 (ite (= i 1) c1 (ite (= i 2) c2
  (ite (= i 3) c3 (ite (= i 4) c4 (ite (= i 5) c5
  (ite (= i 6) c6 (ite (= i 7) c7 (ite (= i 8) c8 0))))))))))
(define-fun delta ((i Int)) Int (+ (count i) (ite (= i dst) 1 0) (ite (= i src) (- 1) 0)))
(define-fun move () Bool
  (and (<= 0 src) (<= src 8) (<= 0 dst) (<= dst 8) (> (count src) 0)
    (= d0 (delta 0)) (= d1 (delta 1)) (= d2 (delta 2))
    (= d3 (delta 3)) (= d4 (delta 4)) (= d5 (delta 5))
    (= d6 (delta 6)) (= d7 (delta 7)) (= d8 (delta 8))))
(define-fun unchanged () Bool
  (and (= d0 c0) (= d1 c1) (= d2 c2) (= d3 c3) (= d4 c4)
       (= d5 c5) (= d6 c6) (= d7 c7) (= d8 c8)))
(define-fun pre () Bool
  (and (> N 0) (>= c0 0) (>= c1 0) (>= c2 0) (>= c3 0) (>= c4 0)
       (>= c5 0) (>= c6 0) (>= c7 0) (>= c8 0)
       (= (+ c0 c1 c2 c3 c4 c5 c6 c7 c8) N)
       (=> reset (and closed (= c8 N)))))
(define-fun post () Bool
  (and (> N 0) (>= d0 0) (>= d1 0) (>= d2 0) (>= d3 0) (>= d4 0)
       (>= d5 0) (>= d6 0) (>= d7 0) (>= d8 0)
       (= (+ d0 d1 d2 d3 d4 d5 d6 d7 d8) N)
       (=> reset2 (and closed2 (= d8 N)))))
(define-fun step () Bool
  (and (not reset)
    (or
      (and move (= closed2 closed) (not reset2)
        (or
          (and (= op 0) (<= 4 src) (<= src 7) (= dst (- src 4))) ; drop owner
          (and (= op 1) (not closed) (or (= src 4) (= src 5)) (= dst (+ src 2))) ; task admission
          (and (= op 2) (or (= src 2) (= src 3) (= src 6) (= src 7)) (= dst (- src 2))) ; physical join
          (and (= op 3) (not closed) (or (= src 4) (= src 6)) (= dst (+ src 1))) ; message escrow
          (and (= op 4) (or (= src 1) (= src 3) (= src 5) (= src 7)) (= dst (- src 1))) ; release/abort
          (and (= op 5) (= src 0) (= dst 8)) ; finalize
          (and (= op 8) (or (= src 2) (= src 3) (= src 6) (= src 7)) (= dst src)) ; cancellation
          (and (= op 9) (or (= src 1) (= src 3) (= src 5) (= src 7)) (= dst src)))) ; publication
      (and (= op 6) (not closed) closed2 (not reset2) unchanged) ; seal
      (and (= op 7) closed closed2 reset2 (= c8 N) unchanged)))) ; reset
; Base case, arbitrary N.
(push)
(assert (and (> N 0) (= c4 N) (= (+ c0 c1 c2 c3 c5 c6 c7 c8) 0)
  (= c0 0) (= c1 0) (= c2 0) (= c3 0) (= c5 0) (= c6 0) (= c7 0) (= c8 0)
  (not closed) (not reset) (not pre)))
(check-sat)
(pop)
; Inductive preservation of nonnegative counts, conservation and reset safety.
(push)
(assert (and pre step (not post)))
(check-sat)
(pop)
; No admission after seal.
(push)
(assert (and pre step closed (or (= op 1) (= op 3))))
(check-sat)
(pop)
; No finalization with owner or debt.
(push)
(assert (and pre step (= op 5) (distinct src 0)))
(check-sat)
(pop)
; Cancellation and publication cannot clear debt.
(push)
(assert (and pre step (or (= op 8) (= op 9)) (not unchanged)))
(check-sat)
(pop)
; Seal cannot reopen; reset is absorbing.
(push)
(assert (and pre step (or (and closed (not closed2)) reset)))
(check-sat)
(pop)
; No reset with an unfinalized allocation.
(push)
(assert (and pre step reset2 (< c8 N)))
(check-sat)
(pop)
; Positive witnesses ensure critical operations are reachable in the relation.
(push)
(assert (and pre step (= op 7) (= N 2)))
(check-sat)
(pop)
(push)
(assert (and pre step (= op 8) (= N 2)))
(check-sat)
(pop)
; Negative control: resetting with one finalized and one live allocation violates post.
(push)
(assert (and pre closed (not reset) (= N 2) (= c8 1) (= c4 1)
  unchanged closed2 reset2 (not post)))
(check-sat)
(pop)
; Negative control: finalizing directly from task-debt category violates the guard.
(push)
(assert (and pre (not reset) (= N 1) (= c2 1) (= op 5) (= src 2) (= dst 8)
  move (= closed2 closed) (not reset2) (not step)))
(check-sat)
(pop)
