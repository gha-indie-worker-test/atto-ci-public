; Stable-domain cumulative counter delta arithmetic only. This is not proof
; of physical allocation provenance, runtime refinement, or observation atomicity.
(set-logic QF_LIA)
(define-fun max () Int 9223372036854775807)
(declare-const a0 Int)
(declare-const f0 Int)
(declare-const a1 Int)
(declare-const f1 Int)
(define-fun pair-ok ((a Int) (f Int)) Bool (and (<= 0 f) (<= f a) (<= a max)))
(define-fun valid () Bool (and (pair-ok a0 f0) (pair-ok a1 f1) (<= a0 a1) (<= f0 f1)))
(define-fun da () Int (- a1 a0))
(define-fun df () Int (- f1 f0))
(define-fun balance0 () Int (- a0 f0))
(define-fun balance1 () Int (- a1 f1))
(define-fun net () Int (- da df))
; 1–2: each gross delta fits a nonnegative signed-i64 byte count.
(push)(assert valid)(assert (or (< da 0) (> da max)))(check-sat)(pop)
(push)(assert valid)(assert (or (< df 0) (> df max)))(check-sat)(pop)
; 3: net change fits signed i64, including decreases.
(push)(assert valid)(assert (or (< net (- max)) (> net max)))(check-sat)(pop)
; 4: exact balance conservation between the two counter observations.
(push)(assert valid)(assert (distinct balance1 (+ balance0 net)))(check-sat)(pop)
; 5: frees cannot exceed prior outstanding ledger balance plus new allocations.
(push)(assert valid)(assert (> df (+ balance0 da)))(check-sat)(pop)
; 6: both resulting ledger balances remain within range.
(push)(assert valid)(assert (or (< balance1 0) (> balance1 max)))(check-sat)(pop)
; 7: zero allocation and free deltas cannot change the ledger balance.
(push)(assert valid)(assert (= da 0))(assert (= df 0))(assert (distinct balance1 balance0))(check-sat)(pop)
; 8–10: non-vacuity at negative, positive, and zero net change.
(push)(assert valid)(assert (= net (- max)))(check-sat)(pop)
(push)(assert valid)(assert (= net max))(check-sat)(pop)
(push)(assert valid)(assert (= net 0))(assert (> da 0))(check-sat)(pop)
; 11: clamping a negative delta to zero violates conservation.
(push)(assert valid)(assert (< net 0))(assert (distinct balance1 (+ balance0 (ite (< net 0) 0 net))))(check-sat)(pop)
; 12: ignoring releases violates conservation.
(push)(assert valid)(assert (> df 0))(assert (distinct balance1 (+ balance0 da)))(check-sat)(pop)
