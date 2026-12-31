; Full-width generation fence, single logical handle, atomic sequential transitions.
(set-logic QF_BV)
(declare-const g (_ BitVec 64))
(declare-const t (_ BitVec 64))
(declare-const active Bool)
(define-fun zero () (_ BitVec 64) #x0000000000000000)
(define-fun one () (_ BitVec 64) #x0000000000000001)
(define-fun cap () (_ BitVec 64) #xffffffffffffffff)
(define-fun acquire () Bool (and (not active) (bvult g cap)))
(define-fun release () Bool (and active (distinct t zero) (= t g)))
(define-fun next_g () (_ BitVec 64) (ite acquire (bvadd g one) g))
(define-fun next_active () Bool (or active acquire))
; Acquire cannot wrap or admit while active.
(push) (assert (and acquire (bvule next_g g))) (check-sat) (pop)
(push) (assert (and acquire active)) (check-sat) (pop)
(push) (assert (and (= g cap) acquire)) (check-sat) (pop)
; A release must match a nonzero live generation.
(push) (assert (and release (or (not active) (distinct t g) (= t zero)))) (check-sat) (pop)
; Once acquired, earlier tokens cannot be valid again.
(push) (assert (and acquire (bvule t g) next_active (= t next_g))) (check-sat) (pop)
; Rejecting acquire preserves generation and active state.
(push) (assert (and (not acquire) (or (distinct next_g g) (xor next_active active)))) (check-sat) (pop)
; Positive witnesses: last acquisition, last valid release.
(push) (assert (and acquire (= next_g cap))) (check-sat) (pop)
(push) (assert (and release (= g cap))) (check-sat) (pop)
; Negative controls: wrapping acquisition, stale release, duplicate release.
(push) (assert (and (not active) (= g cap) (= (bvadd g one) zero))) (check-sat) (pop)
(push) (assert (and active (distinct t zero) (bvult t g))) (check-sat) (pop)
(push) (assert (and (not active) (distinct t zero) (= t g))) (check-sat) (pop)
