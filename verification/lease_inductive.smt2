; Mathematical integers, sequential abstract contract, not runtime refinement.
(set-logic QF_LIA)
(declare-const e Int)
(declare-const w Int)
(declare-const d Int)
(declare-const s Bool)
(declare-const n Int)
(declare-const a Int)
(declare-const t Int)
(define-fun inv ((g Int) (m Int) (l Int) (z Bool)) Bool
  (or (and (= g 0) (= m 0) (= l 0) (not z))
      (and (> g 0) (>= m (- g 1)) (< m l))))
(define-fun live () Bool (and (not s) (>= n w) (>= n 0)))
(define-fun claim () Bool (and live (>= n d) (> a 0)))
(define-fun finish () Bool (and live (< n d) (> t 0) (= t e)))
(define-fun renew () Bool (and finish (> a d)))
; Initial state and inductive closure on all three accepted transitions.
(push) (assert (not (inv 0 0 0 false))) (check-sat) (pop)
(push) (assert (and (inv e w d s) claim (not (inv (+ e 1) n (+ n a) false)))) (check-sat) (pop)
(push) (assert (and (inv e w d s) renew (not (inv e n a false)))) (check-sat) (pop)
(push) (assert (and (inv e w d s) finish (not (inv e n d true)))) (check-sat) (pop)
; Each accepted operation strictly increases lexicographic rank (generation, deadline, watermark, settled).
(push) (assert (and claim (<= (+ e 1) e))) (check-sat) (pop)
(push) (assert (and renew (<= a d))) (check-sat) (pop)
(push) (assert (and finish (or (< n w) s))) (check-sat) (pop)
; No valid stale token and no operations after settlement.
(push) (assert (and finish (< t e))) (check-sat) (pop)
(push) (assert (and s (or claim renew finish))) (check-sat) (pop)
; Boundary/positive witnesses: first claim, renewal and completion from reachable states.
(push) (assert (and (inv e w d s) (= e 0) claim)) (check-sat) (pop)
(push) (assert (and (inv e w d s) renew)) (check-sat) (pop)
(push) (assert (and (inv e w d s) finish)) (check-sat) (pop)
; Negative controls: premature reclaim, inclusive expiry, zero TTL.
(push) (assert (and (inv e w d s) live (< n d) (> a 0))) (check-sat) (pop)
(push) (assert (and (inv e w d s) live (= n d) (> t 0) (= t e) (not (inv e n d true)))) (check-sat) (pop)
(push) (assert (and (inv e w d s) live (>= n d) (= a 0) (not (inv (+ e 1) n (+ n a) false)))) (check-sat) (pop)
